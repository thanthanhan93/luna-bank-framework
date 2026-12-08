export { ID_MAX, ITEM_ID } from '../../../../bin/entity/backlog.mjs';

export const slug = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
