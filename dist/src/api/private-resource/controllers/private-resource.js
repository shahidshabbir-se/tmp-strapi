"use strict";
/**
 * private-resource controller
 */
Object.defineProperty(exports, "__esModule", { value: true });
const strapi_1 = require("@strapi/strapi");
exports.default = strapi_1.factories.createCoreController('api::private-resource.private-resource', () => ({
    async find(ctx) {
        var _a, _b;
        const user = ctx.state.user;
        // If user is a standard member, restrict query filters to member access level
        if (((_a = user === null || user === void 0 ? void 0 : user.role) === null || _a === void 0 ? void 0 : _a.type) === 'member') {
            const currentFilters = ((_b = ctx.query) === null || _b === void 0 ? void 0 : _b.filters) || {};
            ctx.query = {
                ...ctx.query,
                filters: {
                    ...currentFilters,
                    accessLevel: 'member',
                },
            };
        }
        return super.find(ctx);
    },
    async findOne(ctx) {
        var _a, _b, _c, _d;
        const user = ctx.state.user;
        const response = await super.findOne(ctx);
        const accessLevel = ((_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.accessLevel) || ((_c = (_b = response === null || response === void 0 ? void 0 : response.data) === null || _b === void 0 ? void 0 : _b.attributes) === null || _c === void 0 ? void 0 : _c.accessLevel);
        if (((_d = user === null || user === void 0 ? void 0 : user.role) === null || _d === void 0 ? void 0 : _d.type) === 'member' && accessLevel === 'board_only') {
            return ctx.forbidden('Access restricted to board members');
        }
        return response;
    },
}));
