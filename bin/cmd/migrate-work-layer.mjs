export default {
  needsBank: 2,
  stdin: false,
  async run(args) {
    const { migrateMain } = await import('../feature/migrate-work-layer.mjs');
    return migrateMain(args);
  },
};
