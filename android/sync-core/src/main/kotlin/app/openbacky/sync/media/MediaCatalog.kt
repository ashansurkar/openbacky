package app.openbacky.sync.media

import app.openbacky.sync.state.MediaKind

fun interface MediaCatalog {
    fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia>
    fun find(access: MediaAccess, kinds: Set<MediaKind>, keys: Set<String>): List<DiscoveredMedia> = query(access, kinds).filter { it.mediaKey() in keys }
}

class FakeMediaCatalog(
    private val items: MutableList<DiscoveredMedia> = mutableListOf(),
) : MediaCatalog {
    fun replaceAll(next: List<DiscoveredMedia>) {
        items.clear()
        items += next
    }

    fun add(item: DiscoveredMedia) { items += item }

    fun remove(mediaKey: String) { items.removeAll { it.mediaKey() == mediaKey } }

    override fun query(access: MediaAccess, kinds: Set<MediaKind>): List<DiscoveredMedia> {
        if (access.level == MediaAccessLevel.NONE) return emptyList()
        return items.filter { item ->
            item.kind in kinds && access.allows(item.kind)
        }
    }
}
