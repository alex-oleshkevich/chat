package me.aresa.chat.data

import me.aresa.chat.data.Words.t

private val FOLDER = Regex("""^\{"folder":("(?:[^"\\]|\\.)*")""")

/** The folder whose memory has got the line. The answer of the tool may be cut, so only its beginning is read. */
private fun folderOf(step: Step) =
    FOLDER.find(step.detail?.output.orEmpty())?.let { Api.json.decodeFromString<String>(it.groupValues[1]) }

fun stepWords(step: Step): String {
    fun either(now: String, done: String) = if (step.isRunning) t(now) else t(done)

    return when (step.tool) {
        "web_search" -> either("Searching the internet", "Searched the internet")
        "search_folder" -> either("Looking in the folder", "Looked in the folder")
        "search_past" -> either("Looking in your chats and files", "Looked in your chats and files")
        "read_page" -> either("Reading a page", "Read a page")
        "read_file" -> either("Reading a file", "Read a file")
        "look_at_picture" -> either("Looking at a picture", "Looked at a picture")
        "read_earlier" -> either("Reading the beginning of the chat", "Read the beginning of the chat")
        "make_image" -> either("Drawing", "Drew a picture")
        "make_sound" -> either("Recording", "Recorded")
        "make_music" -> either("Composing", "Composed")
        "make_video" -> either("Ordering a video", "Ordered a video")
        "make_pdf" -> either("Making a PDF", "Made a PDF")
        "create_artifact" -> either("Making", "Made")
        "read_artifact" -> either("Looking at the current version", "Looked at the current version")
        "edit_artifact" -> either("Changing", "Changed")
        "remember" -> {
            val folder = if (step.isRunning) null else folderOf(step)
            if (folder == null) either("Remembering", "Remembered")
            else t("Remembered in the folder “:folder”", "folder" to folder)
        }

        "forget" -> either("Forgetting", "Forgot")
        "plan_loop" -> either("Preparing a task", "Prepared a task")
        "keep_finding" -> either("Noting a finding", "Noted a finding")
        "run_code" -> either("Running a program", "Ran a program")
        else -> {
            val parts = step.tool.split('/')
            if (parts.size > 1) "${parts[1]}: ${parts.getOrElse(2) { "" }}" else step.tool.replace('_', ' ')
        }
    }
}

/** Failures that another model would not have helped with. */
private val OWN_REASONS = setOf("refused", "empty", "request_rejected", "used_up", "no_credit")

/** Why the answer ended as it did, or nothing when it is whole. `isAlone`: there is no other model to choose. */
fun problemWords(message: Message, isAlone: Boolean = false): String? =
    when (message.status) {
        "stopped" -> t("Stopped.")
        "truncated" -> t("The answer reached the length limit of this model.")
        "interrupted" -> t("The answer was interrupted on our side.")
        "failed" ->
            when (message.errorCode.takeUnless { isAlone && it !in OWN_REASONS } ?: "alone".takeIf { isAlone }) {
                "alone" -> t("Try again in a minute.")
                "rate_limited" -> t("This model is busy right now. Try again in a minute or choose another one.")
                "refused" -> t("The model declined to answer this.")
                "empty" -> t("The model returned nothing.")
                "request_rejected" -> t("This model could not take the request. The chat may be too long for it.")
                "used_up" -> t("This answer took all it may spend, so it stopped here.")
                "nothing_found" -> t("Nothing was found on the internet.")
                "no_credit" ->
                    t("Models do not answer because of a problem on our side. Your question is kept, try again later.")

                "provider_down" -> t("The model does not respond. Try again or choose another one.")
                else -> t("This model is not available right now. Choose another one.")
            }

        else -> null
    }
