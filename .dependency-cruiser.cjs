/** Frontières de l'architecture hexagonale (ADR-001) : pas de cycle, l'API ne dépend pas des fronts. */
module.exports = {
  forbidden: [
    {
      name: 'pas-de-cycle',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'api-independante-des-fronts',
      severity: 'error',
      from: { path: '^apps/api' },
      to: { path: '^apps/(web|mobile)' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
  },
};
