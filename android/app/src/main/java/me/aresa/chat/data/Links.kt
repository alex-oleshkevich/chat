package me.aresa.chat.data

data class ChatLink(val uid: String, val message: Long? = null)

data class StepLink(val message: Long, val call: String)

private val CHAT = Regex("""^/c/([^/?#]+)(?:\?at=(\d+))?$""")
private val STEP = Regex("""^step:(\d+):(.+)$""", RegexOption.DOT_MATCHES_ALL)

/** The chat and the message a link of a notice points to: /c/<uid>?at=<message>. */
fun chatOf(link: String) =
    CHAT.find(link)?.destructured?.let { (uid, message) -> ChatLink(uid, message.toLongOrNull()) }

/** The step that waits for a yes: step:<message>:<call>. */
fun stepOf(reference: String?) =
    STEP.find(reference.orEmpty())?.destructured?.let { (message, call) -> StepLink(message.toLong(), call) }

fun pageOf(link: String) = link.substringBefore('?').substringBefore('#')

private val LONG_WORD = Regex("""[\p{L}\p{N}]{3,}""")

private fun longWordsOf(text: String) = LONG_WORD.findAll(text.lowercase()).map { it.value }.toSet()

/** The paragraph that shares the most words with the sentence. */
fun closest(paragraphs: List<String>, sentence: String): Int {
    val wanted = longWordsOf(sentence)
    val scores = paragraphs.map { longWordsOf(it).intersect(wanted).size }
    val most = scores.maxOrNull() ?: 0

    return if (most > 1) scores.indexOf(most) else -1
}
