"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = {
    async afterCreate(event) {
        const { result } = event;
        const contactPage = await strapi
            .documents('api::contact-page.contact-page')
            .findFirst();
        const routingEmail = contactPage === null || contactPage === void 0 ? void 0 : contactPage.RoutingEmail;
        if (!routingEmail) {
            strapi.log.warn('collaborative-interest-submission created but no RoutingEmail set on contact-page; skipping email');
            return;
        }
        const orgLine = result.organization
            ? `Organization: ${result.organization}\n`
            : '';
        await strapi.plugins.email.services.email.send({
            to: routingEmail,
            replyTo: result.email,
            subject: `New collaborative interest submission from ${result.name}`,
            text: `Name: ${result.name}\nEmail: ${result.email}\n${orgLine}Interest Area: ${result.interestArea}\n\n${result.message}`,
        });
    },
};
