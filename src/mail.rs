use laravel::mail::Mailable;

#[derive(Mailable)]
#[mail(subject = "You are invited to {workspace}")]
pub struct Invited {
    pub workspace: String,
    pub inviter: String,
    pub url: String,
}

#[derive(Mailable)]
#[mail(subject = "{inviter} shares a skill with you")]
pub struct SkillShared {
    pub inviter: String,
    pub title: String,
    pub url: String,
}
