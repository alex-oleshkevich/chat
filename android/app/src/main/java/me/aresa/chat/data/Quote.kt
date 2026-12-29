package me.aresa.chat.data

/** Spaces, the marks of Markdown and the numbers of sources, which stand in brackets in the source of a text. */
private val UNSEEN = Regex("""[\s*_`#]+|\[\d{1,3}]""")
private val CITED = Regex("""\u2009\d{1,3}\u2009""")

/** Where a text on the screen says the words of a quote taken from its source. */
fun placeOf(text: String, quote: String): IntRange? {
    val wanted = UNSEEN.replace(quote, "")
    if (wanted.isEmpty()) {
        return null
    }
    val hidden = listOf(UNSEEN, CITED).flatMap { signs -> signs.findAll(text).flatMap { it.range } }.toSet()
    val places = text.indices.filter { it !in hidden }
    val start = places.map(text::get).joinToString("").indexOf(wanted, ignoreCase = true)

    return if (start < 0) null else places[start]..places[start + wanted.length - 1]
}
