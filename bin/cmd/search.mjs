export default {
  needsBank: false,
  stdin: false,
  async run(args) {
    try {
      const { searchMain } = await import('../feature/bank/search.mjs');
      return await searchMain(args);
    } catch (e) { console.error(`bank: search: ${e.message}`); return 2; }
  },
};
