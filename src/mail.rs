use laravel::mail::Mailable;

#[derive(Mailable)]
#[mail(subject = "You are invited to {workspace}")]
pub struct Invited {
    pub workspace: String,
    pub inviter: String,
    pub url: String,
}
