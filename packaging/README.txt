JSON VISUALIZER {{VERSION}} - portable
======================================

How to use it
- Run "Json Visualizer.exe". There is nothing to install.
- It needs no other files: the .exe works on its own.
- To open a file, drag it onto the window, use the Open button (Ctrl+O), or right-click it in Explorer and choose Open with > Json Visualizer.

What it does
- A collapsible tree, colored by type. Arrays of objects can be shown as a table (table icon or "View as table"): sort by column and edit with a double click.
- Search keys and values (Ctrl+F, then Enter or F3 for the next result).
- The path of each node in three formats: JSONPath, C# style and SelectToken. They are in the right panel and in the right-click menu.
- Validation: errors show their exact line. Non-standard JSON (comments, NaN, trailing commas) still opens, with a warning.
- Newtonsoft: $type is shown as a tag with the class name, and $ref takes you to the object with that $id.
- Strings that contain JSON (common in PlayerPrefs) can be opened and edited with "View embedded JSON".
- Edit values, keys, types and items, or edit as JSON text. Undo and redo with Ctrl+Z / Ctrl+Y.
- Saving changes only what you edited: formatting, order and comments are kept.
- The first time you save a file in a session, a copy of the original is made: name.json.bak.
- Saves in Base64, gzip or zlib are detected and saved back in the same format.
- Encrypted saves: if you know the game's key, type it on the encrypted file's screen. Every usual scheme is tried automatically: AES, Rijndael-192/256, TripleDES/DES, RC2 and Blowfish (CBC, ECB, CFB, OFB or CTR), AES-GCM, RC4, XXTEA and XOR; the key as text, UTF-16, hex, Base64, a hash (MD5, SHA-1, SHA-256, SHA-512), a PBKDF2 or PasswordDeriveBytes password with its salt, or an Easy Save 3 password. If you know which algorithm the game uses, pick it in Advanced options and the search is faster. If the file has an HMAC signature at the end, it is checked and signed again on save; if the game signs with another key, type it in the salt field (without it the file opens read-only). Saving encrypts it the same way again. The key is not stored.
- Binary saves: MessagePack (also LZ4-compressed by MessagePack-CSharp) and binary plist open as a tree, can be edited and are saved in the same format. Bytes are shown as {"$binary": ...} and dates as {"$date": ...}.
- BinaryFormatter (.NET) opens as a read-only tree, without running anything from the file. The "Export JSON" button saves it as a regular .json file.
- BinaryWriter saves (raw binary): in the hex view, list the fields in order under "Read with a schema", for example:
    version: int
    playerName: string
    position: float[3]
    items: Item[]
    struct Item { id: int  name: string }
  If it does not fit, it tells you which field and byte failed. The file can be edited and saved, and the schema is remembered for that file. The full help is below the form.
- Other binary files are shown in hex.
- Light or dark theme: button at the top right. Language (English or Spanish), app color and notice of new versions: in Settings, next to it.

To update: close the app and put the new "Json Visualizer.exe" in the place of the old one. Settings, the paths of recent files and your schemas are kept in %LOCALAPPDATA%\com.personal.jsonvisualizer, not next to the .exe. Keys are never stored.

Connections: once a day at most, the app asks GitHub whether there is a new version. It sends nothing about you, your files or your keys, and you can turn it off in Settings. There are no other connections.

License: free to use, also at work. Selling Json Visualizer is not allowed. See LICENSE.txt and THIRD-PARTY-NOTICES.txt.

Shortcuts
Ctrl+O open · Ctrl+S save · Ctrl+Shift+S save as · Ctrl+F search · F3 next
Arrow keys to move through the tree · Right/Left arrow to expand/collapse · Enter to edit
F2 rename · Del delete · Ctrl+C copy value · Ctrl+Shift+C copy path

What's new: see the release notes on GitHub (Releases).

Requirements: Windows 10 or 11 with Microsoft Edge WebView2, which is already installed.
If SmartScreen shows a warning ("Windows protected your PC") when you open it, that is because the .exe is not signed: choose "More info" > "Run anyway".
