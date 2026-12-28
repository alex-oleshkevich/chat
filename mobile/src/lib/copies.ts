import { Directory, File, Paths } from 'expo-file-system';

const place = () => new Directory(Paths.cache, 'copies');

/** A place for a copy of something of the person. All of them go away when the person leaves. */
export function copyAt(key: string, name: string) {
    const folder = new Directory(place(), key);
    folder.create({ intermediates: true, idempotent: true });
    const plain = name.replace(/[/\\]/g, ' ').replace(/^[.\s]+/, '');

    return new File(folder, plain || 'file');
}

/** The pickers and the recorder keep their files under these names. */
export function dropCopies() {
    for (const folder of [
        place(),
        ...['DocumentPicker', 'ImagePicker', 'Audio', 'ExpoAudio'].map((name) => new Directory(Paths.cache, name)),
    ]) {
        try {
            if (folder.exists) {
                folder.delete();
            }
        } catch {
            // One that is in use must not keep the others.
        }
    }
}
