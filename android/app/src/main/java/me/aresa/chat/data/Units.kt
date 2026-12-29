package me.aresa.chat.data

import me.aresa.chat.data.Words.t

/** How many base units are in one. The server knows the same names in cards.rs. */
val MEASURES: Map<String, Map<String, Double>> =
    mapOf(
        "length" to
            mapOf(
                "mm" to 0.001,
                "cm" to 0.01,
                "m" to 1.0,
                "km" to 1000.0,
                "in" to 0.0254,
                "ft" to 0.3048,
                "yd" to 0.9144,
                "mi" to 1609.344,
            ),
        "weight" to mapOf("g" to 0.001, "kg" to 1.0, "t" to 1000.0, "oz" to 0.028349523125, "lb" to 0.45359237),
        "volume" to
            mapOf(
                "ml" to 0.001,
                "l" to 1.0,
                "tsp" to 0.00492892159375,
                "tbsp" to 0.01478676478125,
                "cup" to 0.2365882365,
                "pt" to 0.473176473,
                "gal" to 3.785411784,
            ),
        "temperature" to mapOf("c" to 1.0, "f" to 1.0, "k" to 1.0),
        "speed" to mapOf("ms" to 1.0, "kmh" to 1 / 3.6, "mph" to 0.44704, "kn" to 1852 / 3600.0),
        "area" to mapOf("m2" to 1.0, "km2" to 1e6, "ha" to 1e4, "ft2" to 0.09290304, "ac" to 4046.8564224),
        "data" to mapOf("kb" to 1e3, "mb" to 1e6, "gb" to 1e9, "tb" to 1e12),
    )

fun convert(quantity: String, value: Double, from: String, to: String): Double {
    if (quantity == "temperature") {
        val celsius =
            when (from) {
                "f" -> (value - 32) * 5 / 9
                "k" -> value - 273.15
                else -> value
            }

        return when (to) {
            "f" -> celsius * 9 / 5 + 32
            "k" -> celsius + 273.15
            else -> celsius
        }
    }
    val units = MEASURES.getValue(quantity)

    return value * units.getValue(from) / units.getValue(to)
}

fun unitName(unit: String): String =
    when (unit) {
        "mm" -> t("millimeters")
        "cm" -> t("centimeters")
        "m" -> t("meters")
        "km" -> t("kilometers")
        "in" -> t("inches")
        "ft" -> t("feet")
        "yd" -> t("yards")
        "mi" -> t("miles")
        "g" -> t("grams")
        "kg" -> t("kilograms")
        "t" -> t("tonnes")
        "oz" -> t("ounces")
        "lb" -> t("pounds")
        "ml" -> t("milliliters")
        "l" -> t("liters")
        "tsp" -> t("teaspoons")
        "tbsp" -> t("tablespoons")
        "cup" -> t("US cups")
        "pt" -> t("US pints")
        "gal" -> t("US gallons")
        "c" -> "°C"
        "f" -> "°F"
        "k" -> "K"
        "ms" -> t("m/s")
        "kmh" -> t("km/h")
        "mph" -> t("mph")
        "kn" -> t("knots")
        "m2" -> t("square meters")
        "km2" -> t("square kilometers")
        "ha" -> t("hectares")
        "ft2" -> t("square feet")
        "ac" -> t("acres")
        else -> unit.uppercase()
    }
