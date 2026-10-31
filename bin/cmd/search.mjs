export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    try {
      const { searchMain } = await import('../feature/search.mjs'); // lazy: pulls node:sqlite, only `search` pays for it
      return await searchMain(args);
    } catch (e) { console.error(`bank: search: ${e.message}`); return 2; }
  },
};
