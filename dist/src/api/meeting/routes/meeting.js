"use strict";
/**
 * meeting router
 *
 * Custom routes replace the generated CRUD surface so the collection can never
 * be read or written without the Content audience and organizer checks.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    routes: [
        {
            method: 'GET',
            path: '/meetings',
            handler: 'meeting.find',
            config: { policies: [] },
        },
        {
            method: 'GET',
            path: '/meetings/:id',
            handler: 'meeting.findOne',
            config: { policies: [] },
        },
        {
            method: 'GET',
            path: '/meetings/:documentId/roster',
            handler: 'meeting.roster',
            config: { policies: [] },
        },
        {
            method: 'PUT',
            path: '/meetings/:documentId/attendance',
            handler: 'meeting.recordAttendance',
            config: { policies: [] },
        },
    ],
};
