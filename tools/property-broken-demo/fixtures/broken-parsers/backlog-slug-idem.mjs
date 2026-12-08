export { ID_MAX, ITEM_ID } from '../../../../bin/entity/backlog.mjs';
import { ID_MAX } from '../../../../bin/entity/backlog.mjs';

export const slug = (t, max = ID_MAX) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/, '-').slice(0, max).replace(/^-|-$/g, '');
