package me.aresa.chat.data

import androidx.compose.runtime.Immutable
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlin.math.roundToInt

@Immutable
@Serializable
data class ChatItem(
    val uid: String,
    val title: String = "",
    @SerialName("folder_id") val folderId: Long? = null,
    val pinned: Boolean = false,
    val answering: Boolean = false,
    @SerialName("updated_at") val updatedAt: Long = 0,
    val mine: Boolean = true,
    val guests: Int = 0,
    @SerialName("by_task") val byTask: Boolean = false,
    /** Started from an answer of another chat. */
    val forked: Boolean = false,
    /** The chat it stands under in the list. */
    val under: String? = null,
)

/** A chat with the forks that stand under it. */
class Group(val main: ChatItem, val forks: List<ChatItem>) {
    /** As new as the newest chat in it. */
    val updatedAt = maxOf(main.updatedAt, forks.maxOfOrNull { it.updatedAt } ?: 0)
}

fun groupsOf(chats: List<ChatItem>): List<Group> {
    val known = chats.map { it.uid }.toSet()

    return chats.groupBy { chat -> chat.under?.takeIf { it in known } ?: chat.uid }.map { (uid, some) ->
        // An older chat may have been read before the one above it moved.
        val main = some.find { it.uid == uid } ?: some.first()
        Group(main, some - main)
    }
}

@Immutable
@Serializable
data class Folder(val id: Long, val name: String, val instructions: String = "")

@Serializable
data class FolderMemory(
    val text: String = "",
    /** The chats of the folder also know the memory for all chats. */
    @SerialName("sees_common") val seesCommon: Boolean = false,
    @SerialName("updated_at") val updatedAt: Long = 0,
)

@Immutable
@Serializable
data class Side(
    val chats: List<ChatItem> = emptyList(),
    val folders: List<Folder> = emptyList(),
    /** Links of what the person has not seen or decided yet. */
    val news: List<String> = emptyList(),
)

@Immutable
@Serializable
data class Model(
    val id: Long,
    val name: String,
    @SerialName("sees_images") val seesImages: Boolean = false,
    @SerialName("uses_tools") val usesTools: Boolean = false,
    /** Can be asked to think longer. */
    val thinks: Boolean = false,
    val maker: String = "",
    /** In the short list for everybody. The rest stands under "All models". */
    val featured: Boolean = false,
    /** In the short list of this person. */
    val shown: Boolean = featured,
    /** New chats of this person start with it. */
    val main: Boolean = false,
    /** How many times more an answer takes from the plan than one of the first model. */
    val weight: Double = 1.0,
    /** The part of the plan an ordinary answer takes. Null when their own key pays. */
    @SerialName("answer_percent") val answerPercent: Double? = null,
)

/** The part of the plan a question to all these models takes, in words. Null when it takes nothing. */
fun percentTogether(models: List<Model>): String? {
    val percent = models.sumOf { it.answerPercent ?: 0.0 }

    return if (percent <= 0) null else if (percent < 1) "< 1" else "${percent.roundToInt()}"
}

@Immutable
@Serializable
data class Me(
    val user: User,
    val workspace: Workspace,
    val plan: Plan = Plan(),
    /** People may work on their own keys of the providers. */
    @SerialName("own_keys_open") val ownKeysOpen: Boolean = false,
    val models: List<Model> = emptyList(),
    val voice: Voice = Voice(),
    /** The service has a way to search the internet. */
    val internet: Boolean = false,
) {
    @Serializable
    data class User(
        val id: Long,
        val name: String,
        val email: String = "",
        val locale: String = "en",
        val timezone: String? = null,
    )

    @Serializable
    data class Workspace(val id: Long, val name: String, val role: String = "member")

    @Serializable
    data class Plan(
        val name: String? = null,
        val percent: Int = 0,
        @SerialName("own_keys") val ownKeys: Boolean = false,
        /** Nothing more can be paid from it. */
        val over: Boolean = false,
        val free: Free? = null,
    )

    /** The free answers of a person whose plan is used up. */
    @Serializable
    data class Free(val model: Who, val agreed: Boolean = false, val left: Int = 0) {
        val isReady get() = agreed && left > 0

        @Serializable
        data class Who(val name: String)
    }

    /** Nothing while the plan lasts, in a chat with other people and when there is no free model. */
    fun free(isRefused: Boolean, isRoom: Boolean = false): Free? =
        plan.free?.takeIf { !isRoom && !plan.ownKeys && (plan.over || isRefused) }

    @Serializable
    data class Voice(val hears: Boolean = false, val speaks: Boolean = false)
}

@Immutable
@Serializable
data class FileCard(
    val uid: String,
    val name: String = "",
    val kind: String = "other",
    val width: Int? = null,
    val height: Int? = null,
) {
    val isPicture get() = kind == "image"
}

@Immutable
@Serializable
data class Step(
    @SerialName("call_id") val callId: String,
    val seq: Long = 0,
    val tool: String = "",
    val title: String = "",
    val status: String = "running",
    val detail: Detail? = null,
) {
    @Immutable
    @Serializable
    data class Detail(
        val output: String? = null,
        val code: String? = null,
        val ask: Ask? = null,
        val form: JsonObject? = null,
        val card: JsonObject? = null,
    )

    val isRunning get() = status == "running"
    val isAsking get() = status == "asking"
}

@Immutable
@Serializable
data class Ask(
    val title: String = "",
    val rows: List<Labelled> = emptyList(),
    val to: String = "",
    val destroys: Boolean = false,
    @SerialName("seen_by_all") val seenByAll: Boolean = false,
)

@Immutable
@Serializable
data class Labelled(val label: String = "", val value: String = "")

/** How much work the person wants from an answer. */
@Serializable
enum class Depth {
    @SerialName("usual")
    USUAL,

    @SerialName("think")
    THINK,

    @SerialName("research")
    RESEARCH,
}

@Immutable
@Serializable
data class Message(
    val id: Long,
    @SerialName("parent_id") val parentId: Long? = null,
    @SerialName("client_id") val clientId: String? = null,
    val role: String,
    val content: String = "",
    /** A task by schedule asked this, and the content is only its title. */
    @SerialName("by_task") val byTask: Boolean = false,
    val status: String = "done",
    @SerialName("error_code") val errorCode: String? = null,
    @SerialName("model_id") val modelId: Long? = null,
    @SerialName("model_name") val modelName: String? = null,
    /** The model that was asked first and did not answer. */
    @SerialName("stands_in_for") val standsInFor: String? = null,
    val depth: Depth = Depth.USUAL,
    @SerialName("created_at") val createdAt: Long = 0,
    val versions: List<Long> = emptyList(),
    val files: List<FileCard> = emptyList(),
    val steps: List<Step> = emptyList(),
    val sources: List<Source> = emptyList(),
    val artifacts: List<ArtifactLink> = emptyList(),
    val skill: String? = null,
    @SerialName("user_id") val userId: Long? = null,
    val author: String? = null,
    val form: Form? = null,
    val pointed: Pointed? = null,
    val screens: List<JsonObject> = emptyList(),
    /** Ordered videos that are not here yet. */
    val videos: List<Video> = emptyList(),
    /** What the model knows of the chat up to this message, when it no longer reads it whole. */
    val summary: String? = null,
    val research: Research? = null,
    /** Set when other models answered the same question together with this one. */
    val comparison: Comparison? = null,
) {
    @Serializable
    data class Research(
        val state: String = "",
        /** The search ended early, so it can go on. */
        val incomplete: Boolean = false,
        /** The last part with a note. */
        val part: Int? = null,
        val parts: Int? = null,
    )

    @Serializable
    data class Comparison(
        val id: Long,
        val place: Int = 0,
        /** The answer the chat goes on with. */
        @SerialName("picked_id") val pickedId: Long? = null,
        /** The person has chosen it. */
        val decided: Boolean = false,
    )

    @Serializable
    data class Source(val number: Int, val url: String = "", val title: String = "")

    @Serializable
    data class ArtifactLink(val uid: String, val title: String = "", val number: Int = 1)

    @Serializable
    data class Form(@SerialName("call_id") val callId: String = "", val answers: List<Labelled> = emptyList())

    @Serializable
    data class Pointed(val name: String = "")

    @Serializable
    data class Video(val id: Long, val title: String = "", val failed: Boolean = false)

    val isQuestion get() = role == "user"
    val isGrowing get() = status == "streaming"
    val isFailed get() = status == "failed"

    /** There is no answer to keep, so it can be asked for again. */
    val isBroken get() = isFailed || status == "interrupted"

    /** There is a beginning that the model can go on from. */
    val isCut get() = (status == "truncated" || status == "stopped") && content.isNotEmpty()

    /** Can be compared with other answers. */
    val isWhole get() = (status == "done" || status == "truncated") && content.isNotBlank()

    /** The research can look further into its question. */
    val goesOn get() = !isGrowing && research?.incomplete == true && research.state != "failed"

    /** The only addresses a report may link to. Other answers link anywhere. */
    val links get() = if (research == null) null else sources.map { it.url }.toSet()
}

@Serializable
data class MessagePage(
    val messages: List<Message> = emptyList(),
    /** The other answers of the comparisons among these messages. */
    val beside: List<Message> = emptyList(),
    @SerialName("has_more") val hasMore: Boolean = false,
    val cursor: Long = 0,
)

/** The chat itself, without its messages. */
@Immutable
@Serializable
data class ChatCard(
    val uid: String,
    val title: String = "",
    @SerialName("folder_id") val folderId: Long? = null,
    @SerialName("model_id") val modelId: Long? = null,
    val web: Boolean = true,
    val role: String = "owner",
    val temporary: Boolean = false,
    /** Other people write here too. */
    val room: Boolean = false,
    val me: Long = 0,
    /** The models that answer together here. */
    val compare: List<Long> = emptyList(),
    /** The task by schedule whose result this is. */
    val task: String? = null,
    val origin: Origin? = null,
    /** The chats this person started from the answers of this one. */
    val forks: List<Fork> = emptyList(),
) {
    /** A new chat may begin with any ready answer. A temporary chat must leave nothing behind. */
    val mayFork get() = role == "owner" && !temporary
}

/** The answer of another chat this one began with. */
@Immutable
@Serializable
data class Origin(
    /** Null when the old chat is gone. */
    val uid: String? = null,
    val title: String? = null,
    @SerialName("message_id") val messageId: Long? = null,
    /** What the model knows of the old chat instead of its messages. */
    val brief: String? = null,
    /** The last message that came from the old chat. */
    @SerialName("copied_until") val copiedUntil: Long? = null,
)

@Immutable
@Serializable
data class Fork(@SerialName("message_id") val messageId: Long, val uid: String, val title: String = "")

/** What a new chat takes from the old one: its messages or a brief of them. */
enum class ForkKind(val path: String) { MESSAGES("forks"), BRIEF("handoffs") }

@Serializable
data class Begun(val uid: String)

/** What a person sends: a question with everything that goes with it. */
@Immutable
data class Outgoing(
    val text: String,
    val files: List<FileCard> = emptyList(),
    val depth: Depth = Depth.USUAL,
    /** Said by voice, and the answer will be heard and not read. */
    val aloud: Boolean = false,
    /** The models that answer together. */
    val compare: List<Long> = emptyList(),
    val research: Wish? = null,
)

/** Where the answers of a comparison differ. */
@Immutable
@Serializable
data class Differences(val answers: List<Long> = emptyList(), val rows: List<Row> = emptyList()) {
    @Immutable
    @Serializable
    data class Row(
        val about: String = "",
        /** One entry for every answer. */
        val said: List<Said> = emptyList(),
        /** The number of the answer that stands alone. Zero when none does. */
        val odd: Int = 0,
    )

    /** An empty quote means that the words were not found in the answer. */
    @Immutable
    @Serializable
    data class Said(val words: String = "", val quote: String = "")
}

/** The questions of this person that wait for their turn. The server sends them one by one. */
@Immutable
@Serializable
data class Line(
    val questions: List<Waiting> = emptyList(),
    val paused: Boolean = false,
    /** Why the last one was refused. */
    val reason: String? = null,
    val status: Int? = null,
) {
    /** The plan was not enough for it. */
    val isUsedUp get() = status == 402

    @Immutable
    @Serializable
    data class Waiting(
        @SerialName("client_id") val clientId: String,
        val content: String = "",
        val files: List<FileCard> = emptyList(),
        val depth: Depth = Depth.USUAL,
    )
}

@Immutable
@Serializable
data class Notice(
    val id: Long,
    val kind: String = "",
    val title: String = "",
    val body: String = "",
    val link: String = "/",
    val reference: String? = null,
    val needs: Boolean = false,
    @SerialName("is_new") val isNew: Boolean = false,
    @SerialName("created_at") val createdAt: Long = 0,
)

@Immutable
@Serializable
data class ShelfItem(
    val uid: String,
    val name: String = "",
    val kind: String = "",
    @SerialName("is_artifact") val isArtifact: Boolean = false,
    val starred: Boolean = false,
    val start: String? = null,
    @SerialName("updated_at") val updatedAt: Long = 0,
)

@Serializable
data class Items<T>(val items: List<T> = emptyList(), @SerialName("has_more") val hasMore: Boolean = false)

/** A chat found by its words. */
@Immutable
@Serializable
data class Hit(
    val uid: String,
    val title: String = "",
    val snippet: String? = null,
    @SerialName("message_id") val messageId: Long? = null,
    /** In how many more messages of the chat the words are. */
    val more: Int = 0,
)

/** A place in a chat: a question, or the text around the words with the words marked. */
@Immutable
@Serializable
data class Mark(val id: Long, val text: String = "", @SerialName("created_at") val createdAt: Long = 0)

@Immutable
@Serializable
data class SourceText(
    val title: String = "",
    val url: String = "",
    val text: String = "",
    @SerialName("read_at") val readAt: Long = 0,
)
