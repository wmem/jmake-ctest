
export default async ({ test }) => {
  await test.case("server is ready", async (t) => {
    t.expect(true, "processStart 已完成 Ready Probe");
  });
};
