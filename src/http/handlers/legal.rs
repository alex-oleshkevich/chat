use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

use crate::actions::payments::Gateway;
use crate::config::company::Company;

pub async fn show(Params(page): Params<String>) -> laravel::Result<Page> {
    let company = Company::current();
    laravel::abort_unless(company.is_known(), 404)?;
    let (title, text) = match page.as_str() {
        "privacy" => ("Privacy policy", include_str!("../../../resources/legal/privacy.md")),
        "terms" => ("Terms of service", include_str!("../../../resources/legal/terms.md")),
        "refunds" => ("Refunds", include_str!("../../../resources/legal/refunds.md")),
        _ => laravel::abort!(404),
    };
    let gateway = Gateway::current();
    let (seller, terms, work) = match gateway {
        Gateway::Paddle => (
            "Paddle, our seller of record",
            "Payments are taken by Paddle, which is the seller of record and adds the taxes of your country.",
            "sells the plans, takes the payment",
        ),
        Gateway::Bepaid => (
            "bePaid for :company, the seller",
            "The seller is :company, payments are taken by bePaid, and the price includes taxes.",
            "takes the payment",
        ),
    };
    let text = text
        .replace(":seller", seller)
        .replace(":payment_terms", terms)
        .replace(":payment_work", work)
        .replace(":gateway", gateway.name())
        .replace(":company", &company.name)
        .replace(":address", &company.address)
        .replace(":email", &company.email)
        .replace(":site", laravel::config().app.url.trim_end_matches('/'));

    Ok(inertia::render("Legal", props! { title, text }))
}
