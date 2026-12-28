use laravel::ai::Schema;
use laravel::time::civil::{Date, Time};
use laravel::time::{Span, Timestamp, ZonedDateTime};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Schema)]
#[serde(rename_all = "snake_case")]
pub enum Every {
    Hour,
    Day,
    Week,
    Month,
}

/// When a loop runs, in the time zone of its owner.
// No field has `serde(default)`: models are told that such a field may be null, and a null cannot be read back.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Schema)]
pub struct Cadence {
    pub every: Every,
    /// Hour and minute like 09:30. For an hourly loop only the minutes matter.
    pub time: String,
    /// Days of the week for a weekly loop: 1 is Monday, 7 is Sunday. Otherwise empty.
    pub weekdays: Vec<u8>,
    /// The day of the month for a monthly loop, 1 to 31. In a shorter month it is the last day. Otherwise 1.
    pub month_day: u8,
}

impl Cadence {
    fn clock(&self) -> Option<Time> {
        let (hour, minute) = self.time.split_once(':')?;

        Time::new(hour.parse().ok()?, minute.parse().ok()?, 0, 0).ok()
    }

    pub fn is_valid(&self) -> bool {
        self.clock().is_some()
            && match self.every {
                Every::Week => !self.weekdays.is_empty() && self.weekdays.iter().all(|day| (1..=7).contains(day)),
                Every::Month => (1..=31).contains(&self.month_day),
                Every::Hour | Every::Day => true,
            }
    }

    /// The first moment after `now`. A clock change moves a run that falls into the missing hour, never drops it.
    pub fn next(&self, now: Timestamp, timezone: &str) -> Option<Timestamp> {
        let now: ZonedDateTime = now.in_tz(timezone).ok()?;
        let clock = self.clock()?;
        if self.every == Every::Hour {
            let hour = now
                .with()
                .minute(clock.minute())
                .second(0)
                .subsec_nanosecond(0)
                .build()
                .ok()?;
            let next = if hour > now {
                hour
            } else {
                hour.checked_add(Span::new().hours(1)).ok()?
            };

            return Some(next.timestamp());
        }

        let mut day = now.date();
        for _ in 0..70 {
            if self.falls_on(day) {
                let moment = day.to_datetime(clock).in_tz(timezone).ok()?;
                if moment > now {
                    return Some(moment.timestamp());
                }
            }
            day = day.tomorrow().ok()?;
        }

        None
    }

    fn falls_on(&self, day: Date) -> bool {
        match self.every {
            Every::Week => {
                u8::try_from(day.weekday().to_monday_one_offset()).is_ok_and(|day| self.weekdays.contains(&day))
            }
            Every::Month => {
                let wanted = i8::try_from(self.month_day).unwrap_or(1).min(day.days_in_month());

                day.day() == wanted
            }
            Every::Hour | Every::Day => true,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn next(cadence: &Cadence, now: &str) -> String {
        cadence.next(now.parse().unwrap(), "Europe/Warsaw").unwrap().to_string()
    }

    fn at(every: Every, time: &str) -> Cadence {
        Cadence {
            every,
            time: time.to_owned(),
            weekdays: vec![1, 5],
            month_day: 31,
        }
    }

    #[test]
    fn the_next_run_follows_the_calendar_of_the_owner() {
        assert_eq!(
            next(&at(Every::Day, "09:00"), "2026-12-26T07:59:00Z"),
            "2026-12-26T08:00:00Z"
        );
        assert_eq!(
            next(&at(Every::Day, "09:00"), "2026-12-26T08:00:00Z"),
            "2026-12-27T08:00:00Z"
        );
        assert_eq!(
            next(&at(Every::Week, "08:30"), "2026-12-26T12:00:00Z"),
            "2026-12-28T07:30:00Z"
        );
        assert_eq!(
            next(&at(Every::Month, "10:00"), "2027-02-01T12:00:00Z"),
            "2027-02-28T09:00:00Z"
        );
        assert_eq!(
            next(&at(Every::Hour, "00:15"), "2026-12-26T07:20:00Z"),
            "2026-12-26T08:15:00Z"
        );
    }

    #[test]
    fn a_missing_hour_moves_the_run_and_a_wrong_schedule_has_none() {
        assert_eq!(
            next(&at(Every::Day, "02:30"), "2027-03-27T12:00:00Z"),
            "2027-03-28T01:30:00Z"
        );
        assert_eq!(
            at(Every::Day, "nine").next("2027-03-27T12:00:00Z".parse().unwrap(), "UTC"),
            None
        );
        assert!(
            !Cadence {
                weekdays: vec![],
                ..at(Every::Week, "08:00")
            }
            .is_valid()
        );
    }
}
