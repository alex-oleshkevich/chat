package me.aresa.chat.data

/** Puts two texts together so that nothing typed is lost. */
fun merge(base: String, mine: String, theirs: String): String =
    when {
        mine == base || theirs.startsWith(mine) || theirs.endsWith(mine) -> theirs
        theirs == base || mine.startsWith(theirs) || mine.endsWith(theirs) -> mine
        base.isNotEmpty() && base in theirs -> theirs.replaceFirst(base, mine)
        else -> "$theirs\n\n$mine"
    }
