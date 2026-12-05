#define _DEFAULT_SOURCE
#define _POSIX_C_SOURCE 200809L
#define CAUTEST_MACHINE_AGENT 1
static void machine_redirect_output(void);
static void machine_exec_process(const char *path);
/* 共享 endpoint 与本地内核 ABI，物理机使用独立入口，不分派 UML 的关机命令。 */
#include "../uml-guest-agent/guest_agent.c"
#include <sys/file.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/utsname.h>
#include <time.h>

#define MACHINE_MODULES 64
#ifndef MACHINE_LOCK_FILE
#define MACHINE_LOCK_FILE "/tmp/jmake-ctest-machine.lock"
#endif
#ifndef MACHINE_DIRTY_FILE
#define MACHINE_DIRTY_FILE "/tmp/jmake-ctest-machine.dirty"
#endif
#ifndef MACHINE_MODULE_DIR
#define MACHINE_MODULE_DIR "/sys/module"
#endif
static char *machine_args[34];
static volatile sig_atomic_t machine_stopped;
static long long machine_deadline;
struct machine_module { char *name; char *path; char *args[34]; int loaded; };
static struct machine_module machine_modules[MACHINE_MODULES];
static size_t machine_module_count;
static int machine_kmsg = -1, machine_kernel_log = -1;

static long long machine_now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (long long)t.tv_sec * 1000 + t.tv_nsec / 1000000; }
static void machine_signal(int signo) { (void)signo; machine_stopped = 1; }
static int machine_alive(void) { return !machine_stopped && machine_now() < machine_deadline; }
/* 启动期间不读取控制数据，但连接关闭时必须停止等待和装载。清理不受此限制。 */
static int machine_input_closed(void) {
    struct pollfd input = {STDIN_FILENO, 0, 0};
    return poll(&input, 1, 0) > 0 && (input.revents & (POLLHUP | POLLERR | POLLNVAL));
}
/* 标准输出和 socket 都可能因对端停读而堵塞，转发仍须服从监督超时。 */
static int machine_forward(int fd, const void *data, size_t size) {
    const char *bytes = data;
    while (size && machine_alive()) {
        ssize_t count = write(fd, bytes, size);
        if (count > 0) { bytes += count; size -= (size_t)count; }
        else if (count < 0 && (errno == EINTR || errno == EAGAIN)) { struct pollfd target = {fd, POLLOUT, 0}; (void)poll(&target, 1, 100); }
        else return -1;
    }
    return size ? -1 : 0;
}
static char *machine_hex(const char *text) {
    size_t n = strlen(text), i; char *result;
    if (n % 2 || n > 131072) return NULL;
    result = calloc(n / 2 + 1, 1); if (!result) return NULL;
    for (i = 0; i < n; i += 2) { int a = hex_value(text[i]), b = hex_value(text[i+1]); if (a < 0 || b < 0 || !(a | b)) { free(result); return NULL; } result[i/2] = (char)((a << 4) | b); }
    return result;
}
static int machine_settings(void) {
    FILE *f = fopen("launch", "r"); char *line = NULL; size_t capacity = 0, count = 1;
    if (!f) return -1;
    while (getline(&line, &capacity, f) >= 0) {
        char *value, *end; line[strcspn(line, "\r\n")] = 0;
        if (line[0] == 'A' && line[1] == '\t') { if (count >= 33 || !(machine_args[count++] = machine_hex(line + 2))) goto fail; }
        else if (line[0] == 'E' && line[1] == '\t') {
            char *key = line + 2; end = strchr(key, '\t'); if (!end) goto fail; *end++ = 0;
            if (!*key || strchr(key, '=') || !(value = machine_hex(end))) goto fail;
            if (setenv(key, value, 1)) { free(value); goto fail; } free(value);
        } else goto fail;
    }
    free(line); fclose(f); return 0;
fail:
    free(line); fclose(f); return -1;
}
static void machine_redirect_output(void) {
    struct stat directory;
    int out = open("stdout.log", O_WRONLY | O_CREAT | O_TRUNC, 0600);
    int err = open("stderr.log", O_WRONLY | O_CREAT | O_TRUNC, 0600);
    if (out < 0 || err < 0 || dup2(out, 1) < 0 || dup2(err, 2) < 0) _exit(126);
    if (!geteuid() && !stat(".", &directory)) {
        if (fchown(out, directory.st_uid, directory.st_gid) || fchown(err, directory.st_uid, directory.st_gid)) _exit(126);
    }
    if (out > 2) close(out);
    if (err > 2) close(err);
}
static void machine_exec_process(const char *path) { machine_args[0] = (char *)path; execv(path, machine_args); }
static int machine_command(char *const *args, int cleanup) {
    pid_t child; int status; long long until = machine_now() + (cleanup ? 5000 : 30000);
    if (!cleanup && (!machine_alive() || machine_input_closed())) return -1;
    child = fork();
    if (child == 0) { dup2(STDERR_FILENO, STDOUT_FILENO); execvp(args[0], args); _exit(127); }
    if (child < 0) return -1;
    do {
        pid_t waited = waitpid(child, &status, WNOHANG);
        if (waited == child) return WIFEXITED(status) && !WEXITSTATUS(status) ? 0 : -1;
        if (waited < 0 && errno != EINTR) return -1;
        if ((!cleanup && (!machine_alive() || machine_input_closed())) || machine_now() >= until) break;
        usleep(20000);
    } while (1);
    kill(child, SIGKILL); (void)waitpid(child, &status, WNOHANG); return -1;
}
static int machine_load(void) {
    FILE *f = fopen("modules", "r"); char *line = NULL; size_t capacity = 0;
    if (!f) return -1;
    while (getline(&line, &capacity, f) >= 0) {
        struct machine_module *m; char *save, *token, sys[512]; size_t n = 2;
        if (machine_module_count == MACHINE_MODULES) goto fail;
        line[strcspn(line, "\r\n")] = 0; m = &machine_modules[machine_module_count];
        token = strtok_r(line, "\t", &save); if (!token || strspn(token, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_") != strlen(token)) goto fail;
        m->name = strdup(token); token = strtok_r(NULL, "\t", &save); if (!token || !(m->path = machine_hex(token))) goto fail;
        m->args[0] = "insmod"; m->args[1] = m->path;
        while ((token = strtok_r(NULL, "\t", &save))) { if (n >= 33 || !(m->args[n++] = machine_hex(token))) goto fail; }
        snprintf(sys, sizeof(sys), "%s/%s", MACHINE_MODULE_DIR, m->name);
        if (!access(sys, F_OK)) { dprintf(2, "jmake-ctest: 已加载同名模块 %s\n", m->name); goto fail; }
        ++machine_module_count;
        if (machine_command(m->args, 0)) {
            /* insmod 被中断前可能已经装载成功，仍需回收本次出现的模块。 */
            if (!access(sys, F_OK)) m->loaded = 1;
            dprintf(2, "jmake-ctest: insmod 失败 %s\n", m->name); goto fail;
        }
        m->loaded = 1;
    }
    free(line); fclose(f); return machine_alive() && !machine_input_closed() ? 0 : -1;
fail:
    free(line); fclose(f); return -1;
}
static int machine_unload(void) {
    int failed = 0; size_t i = machine_module_count;
    while (i) { struct machine_module *m = &machine_modules[--i]; if (m->loaded) { char *args[] = {"rmmod", m->name, NULL}; if (machine_command(args, 1)) { dprintf(2, "jmake-ctest: rmmod 失败 %s\n", m->name); failed = 1; } } }
    return failed;
}
static void machine_kernel_logs(void) {
    char buffer[8192]; ssize_t count;
    if (machine_kmsg < 0 || machine_kernel_log < 0) return;
    { unsigned int remaining = 64; while (remaining-- && (count = read(machine_kmsg, buffer, sizeof(buffer))) > 0) (void)write_all(machine_kernel_log, buffer, (size_t)count); }
}
static int machine_lock(long timeout) {
    mode_t mask; int fd = open(MACHINE_LOCK_FILE, O_RDONLY | O_CLOEXEC | O_NOFOLLOW); struct stat st;
    if (fd < 0 && errno == ENOENT) { mask = umask(0); fd = open(MACHINE_LOCK_FILE, O_RDONLY | O_CREAT | O_EXCL | O_CLOEXEC | O_NOFOLLOW, 0666); umask(mask); if (fd < 0 && errno == EEXIST) fd = open(MACHINE_LOCK_FILE, O_RDONLY | O_CLOEXEC | O_NOFOLLOW); }
    if (fd < 0 || fstat(fd, &st) || !S_ISREG(st.st_mode)) { if (fd >= 0) close(fd); return -1; }
    { long long until = machine_now() + timeout;
      while (flock(fd, LOCK_EX | LOCK_NB)) { if ((errno != EWOULDBLOCK && errno != EINTR) || !machine_alive() || machine_input_closed() || machine_now() >= until) { close(fd); return -1; } usleep(20000); }
    }
    if (!machine_alive() || machine_input_closed()) { close(fd); return -1; }
    return fd;
}
static int machine_loop(int fd, const struct catalog *catalog_input) {
    struct catalog catalog = *catalog_input;
    if (send_line(fd, "CAUTEST_AGENT_READY 1 %s %ld", catalog.build_id, (long)getpid())) return 1;
    for (;;) {
        char command[256], endpoint[AGENT_MAX_ENDPOINT], trailing; unsigned int argc; struct catalog_entry *entry;
        if (read_command(fd, command, sizeof(command))) return 0;
        if (sscanf(command, "OPEN %63s %c", endpoint, &trailing) == 1) {
            entry = catalog_find(&catalog, endpoint);
            if (!entry || (strcmp(entry->type, "kernel") && strcmp(entry->type, "process"))) { if (write_all(fd, "DENY\n", 5)) return 1; continue; }
            if (write_all(fd, "OK\n", 3)) return 1;
            if ((!strcmp(entry->type, "kernel") && kernel_session(fd, entry)) || (!strcmp(entry->type, "process") && process_session(fd, entry))) return 1;
        } else if (sscanf(command, "EXEC %63s %u %c", endpoint, &argc, &trailing) == 2) {
            entry = catalog_find(&catalog, endpoint); if (!entry || execute_catalog(fd, entry, argc)) return 1;
        } else if (!strcmp(command, "GOODBYE")) { if (write_all(fd, "BYE\n", 4)) return 1; }
        else if (write_all(fd, "DENY\n", 5)) return 1;
    }
}
int main(int argc, char **argv) {
    struct catalog catalog; struct utsname kernel; struct sigaction action; int lock = -1, sockets[2], status = 0, result = 1, cleanup_failed; pid_t worker = -1;
    char boot[128]; FILE *boot_file;
    if (argc != 6) { dprintf(2, "用法: agent timeout_ms lock_timeout_ms kernel_release boot_id catalog\n"); return 2; }
    machine_deadline = machine_now() + atol(argv[1]);
    memset(&action, 0, sizeof(action)); action.sa_handler = machine_signal; sigaction(SIGTERM, &action, NULL); sigaction(SIGINT, &action, NULL); sigaction(SIGHUP, &action, NULL); signal(SIGPIPE, SIG_IGN);
    lock = machine_lock(atol(argv[2])); if (lock < 0) { dprintf(2, "jmake-ctest: 目标机忙或锁获取失败\n"); goto done; }
    boot_file = fopen("/proc/sys/kernel/random/boot_id", "r");
    if (!boot_file || !fgets(boot, sizeof(boot), boot_file)) { if (boot_file) fclose(boot_file); goto done; } fclose(boot_file); boot[strcspn(boot, "\r\n")] = 0;
    if (uname(&kernel) || strcmp(kernel.release, argv[3]) || strcmp(boot, argv[4])) { dprintf(2, "jmake-ctest: 目标机内核或启动身份在预检后改变\n"); goto done; }
    if (!access(MACHINE_DIRTY_FILE, F_OK)) { dprintf(2, "jmake-ctest: 上次模块清理失败，请检查机器并移除 %s\n", MACHINE_DIRTY_FILE); goto done; }
    if (!geteuid()) {
        struct stat directory;
        machine_kmsg = open("/dev/kmsg", O_RDONLY | O_NONBLOCK | O_CLOEXEC);
        machine_kernel_log = open("kernel.log", O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
        if (machine_kmsg >= 0) (void)lseek(machine_kmsg, 0, SEEK_END);
        else dprintf(2, "jmake-ctest: 无法读取 /dev/kmsg: %s\n", strerror(errno));
        if (machine_kernel_log >= 0 && !stat(".", &directory) && fchown(machine_kernel_log, directory.st_uid, directory.st_gid)) dprintf(2, "jmake-ctest: 内核日志所有权设置失败: %s\n", strerror(errno));
    }
    if (load_catalog(argv[5], &catalog) || machine_settings() || machine_load()) { dprintf(2, "jmake-ctest: 会话准备失败\n"); goto done; }
    if (socketpair(AF_UNIX, SOCK_STREAM, 0, sockets)) goto done;
    worker = fork();
    if (worker == 0) { close(sockets[0]); close(lock); setpgid(0, 0); _exit(machine_loop(sockets[1], &catalog)); }
    close(sockets[1]); if (worker < 0) { close(sockets[0]); goto done; } (void)setpgid(worker, worker);
    (void)fcntl(sockets[0], F_SETFL, fcntl(sockets[0], F_GETFL) | O_NONBLOCK);
    (void)fcntl(1, F_SETFL, fcntl(1, F_GETFL) | O_NONBLOCK);
    result = 0;
    while (machine_alive()) {
        struct pollfd fds[2] = {{0, POLLIN, 0}, {sockets[0], POLLIN, 0}}; char bytes[8192]; int polled = poll(fds, 2, 100);
        machine_kernel_logs();
        if (polled < 0) { if (errno == EINTR) continue; result = 1; break; }
        if (fds[1].revents & (POLLIN | POLLHUP | POLLERR)) { ssize_t n = read(sockets[0], bytes, sizeof(bytes)); if (n <= 0) { result = 1; break; } if (machine_forward(1, bytes, (size_t)n)) break; }
        if (fds[0].revents & (POLLIN | POLLHUP | POLLERR)) { ssize_t n = read(0, bytes, sizeof(bytes)); if (n <= 0) break; if (machine_forward(sockets[0], bytes, (size_t)n)) { result = 1; break; } }
    }
    if (!machine_alive()) { dprintf(2, "jmake-ctest: 会话取消或达到硬超时\n"); result = 1; }
    close(sockets[0]); kill(-worker, SIGTERM);
    { long long until = machine_now() + 1000; while (waitpid(worker, &status, WNOHANG) == 0 && machine_now() < until) usleep(20000); }
    kill(-worker, SIGKILL); (void)waitpid(worker, &status, WNOHANG);
done:
    cleanup_failed = machine_unload();
    if (cleanup_failed) {
        int dirty = open(MACHINE_DIRTY_FILE, O_WRONLY | O_CREAT | O_NOFOLLOW, 0600);
        if (dirty >= 0) { (void)write_all(dirty, "模块卸载失败\n", strlen("模块卸载失败\n")); close(dirty); }
        result = 1;
    }
    machine_kernel_logs();
    if (machine_kmsg >= 0) close(machine_kmsg);
    if (machine_kernel_log >= 0) close(machine_kernel_log);
    if (lock >= 0) close(lock);
    /* 客户端 SSH 退出不能证明远端已清理；最后发布独立的清理完成记录。 */
    {
        struct stat directory; char text[32]; int length;
        int completion = open("completion.tmp", O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
        length = snprintf(text, sizeof(text), "%d %d\n", result, cleanup_failed);
        if (completion < 0 || write_all(completion, text, (size_t)length)) result = 1;
        if (completion >= 0) {
            if (!geteuid() && !stat(".", &directory) && fchown(completion, directory.st_uid, directory.st_gid)) result = 1;
            close(completion);
            if (rename("completion.tmp", "completion")) result = 1;
        }
    }
    return result;
}
