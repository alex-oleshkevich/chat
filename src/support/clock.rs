pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;

pub fn now_ms() -> i64 {
    laravel::now().timestamp().as_millisecond()
}
