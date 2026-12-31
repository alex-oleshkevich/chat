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
    let words = gateway.words();
    let text = text
        .replace(":seller", words.seller)
        .replace(":payment_terms", words.terms)
        .replace(":payment_work", words.work)
        .replace(":gateway", gateway.name())
        .replace(":company", &company.name)
        .replace(":address", &company.address)
        .replace(":email", &company.email)
        .replace(":site", laravel::config().app.url.trim_end_matches('/'));

    Ok(inertia::render("Legal", props! { title, text }))
}
