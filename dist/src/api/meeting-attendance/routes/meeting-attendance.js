"use strict";
/**
 * meeting-attendance router
 *
 * Attendance is written only through the organizer-gated meeting controller
 * (`PUT /meetings/:documentId/attendance`). No generated CRUD routes are
 * registered, so a direct request cannot read or write an attendance record.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    routes: [],
};
