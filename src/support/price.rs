use laravel::ai::Usage;
use laravel::db;
use serde::Serialize;

/// Pico-dollars per token, which is the same number as micro-dollars per million tokens.
#[derive(Debug, Clone, Serialize, db::FromRow)]
pub struct Price {
    pub input_pico: i64,
    pub output_pico: i64,
    pub cache_read_pico: i64,
    pub cache_write_pico: i64,
    pub long_after_tokens: Option<i64>,
    pub long_multiplier: i64,
}

#[derive(Debug, Clone)]
pub struct Entry {
    pub meter: &'static str,
    pub quantity: i64,
    pub unit_price_pico: Option<i64>,
    pub amount_nano: i64,
}

impl Price {
    pub fn entries(&self, usage: &Usage) -> Vec<Entry> {
        let tokens = |count: u64| i64::try_from(count).unwrap_or(i64::MAX);
        let factor = match self.long_after_tokens {
            Some(limit) if tokens(usage.input_tokens) > limit => self.long_multiplier,
            _ => 1,
        };

        [
            ("input", usage.uncached_input_tokens(), self.input_pico),
            (
                "cache_read",
                usage.cache_read_input_tokens.unwrap_or(0),
                self.cache_read_pico,
            ),
            (
                "cache_write",
                usage.cache_write_input_tokens.unwrap_or(0),
                self.cache_write_pico,
            ),
            ("output", usage.output_tokens, self.output_pico),
        ]
        .into_iter()
        .filter(|(_, count, _)| *count > 0)
        .map(|(meter, count, unit)| {
            let (quantity, unit) = (tokens(count), unit * factor);

            Entry {
                meter,
                quantity,
                unit_price_pico: Some(unit),
                amount_nano: pico_to_nano(quantity, unit),
            }
        })
        .collect()
    }

    /// How many output tokens fit into the money that is left after the input is paid.
    pub fn affordable_output(&self, input_tokens: u64, nano: i64) -> u64 {
        let input = Usage {
            input_tokens,
            ..Usage::default()
        };
        let factor = match self.long_after_tokens {
            Some(limit) if i64::try_from(input_tokens).unwrap_or(i64::MAX) > limit => self.long_multiplier,
            _ => 1,
        };
        let left = i128::from(nano - self.cost_nano(&input)) * 1000;
        let unit = i128::from(self.output_pico * factor);

        if left <= 0 {
            return 0;
        }
        if unit == 0 {
            return u64::MAX;
        }

        u64::try_from(left / unit).unwrap_or(u64::MAX)
    }

    pub fn cost_nano(&self, usage: &Usage) -> i64 {
        self.entries(usage).iter().map(|entry| entry.amount_nano).sum()
    }
}

fn pico_to_nano(quantity: i64, unit_pico: i64) -> i64 {
    let pico = i128::from(quantity) * i128::from(unit_pico);

    i64::try_from((pico + 999) / 1000).unwrap_or(i64::MAX)
}

pub fn estimate_tokens(chars: usize) -> u64 {
    chars as u64 * 2 / 5 + 1
}

#[cfg(test)]
mod tests {
    use super::*;

    fn usage(input: u64, cached: u64, output: u64) -> Usage {
        Usage {
            input_tokens: input,
            output_tokens: output,
            cache_read_input_tokens: Some(cached),
            ..Usage::default()
        }
    }

    #[test]
    fn cached_tokens_are_not_billed_twice_and_long_prompts_cost_more() {
        let price = Price {
            input_pico: 100_000,
            output_pico: 500_000,
            cache_read_pico: 10_000,
            cache_write_pico: 0,
            long_after_tokens: Some(100),
            long_multiplier: 5,
        };

        assert_eq!(price.cost_nano(&usage(100, 0, 10)), 15_000);
        assert_eq!(price.cost_nano(&usage(100, 40, 10)), 6_000 + 400 + 5_000);
        assert_eq!(price.cost_nano(&usage(101, 0, 10)), 50_500 + 25_000);
    }

    #[test]
    fn an_answer_never_costs_more_than_the_money_left() {
        let price = Price {
            input_pico: 1_000_000,
            output_pico: 20_000_000,
            cache_read_pico: 100_000,
            cache_write_pico: 1_250_000,
            long_after_tokens: Some(1_000),
            long_multiplier: 2,
        };

        for input in [500, 2_000] {
            let output = price.affordable_output(input, 100_000_000);
            assert!(price.cost_nano(&usage(input, 0, output)) <= 100_000_000);
            assert!(price.cost_nano(&usage(input, 0, output + 1)) > 100_000_000);
        }
        assert_eq!(price.affordable_output(1_000_000, 1_000), 0);
    }

    #[test]
    fn rounding_never_makes_paid_work_free() {
        assert_eq!(pico_to_nano(1, 1), 1);
        assert_eq!(pico_to_nano(0, 1), 0);
        assert_eq!(pico_to_nano(1_000_000, 4_000_000), 4_000_000_000);
    }
}
