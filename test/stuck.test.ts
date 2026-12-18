// Notes on the relay whose names no device can write as a file (D5): never
// written, reported, and given a way out on the relay. Fixtures only.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { DocHandle } from "@automerge/automerge-repo/slim";
import { MemoryFiles } from "../src/notes.ts";
import { fileableName, localNameProblem } from "../src/schema.ts";
import { addEntry, removeEntry, renameEntry } from "../src/sync/structure.ts";
import { unwritable } from "../src/sync/sync.ts";
import { eventually, folder, note } from "./helpers.ts";
import { connected, plugin, relayView, relayWithNotes, stopAll } from "./setup.ts";

afterEach(stopAll);

const STUCK = "Test/Meeting 9:30.md";

// A note in a folder on the relay, written over MCP by a relay that did not
// yet refuse the name.
function addToRelay(setup: ReturnType<typeof relayWithNotes>, folderName: string, name: string, text: string) {
	const handle = note(setup.relay, name, text);
	const holder = folder(setup.relay, folderName, [[name, handle]]);
	setup.root.change((doc: any) => addEntry(doc, folderName, "folder", holder.url));
	return { handle, holder };
}

const OTHERS = {
	"hello.md": "# Hello\n\nFrom Claude.\n",
	"Art Projects/Personal Heat Map.md": "---\ntags: [art]\n---\nHeat map\r\n",
	"Art Projects/Personal Heat Map - Interface Option 2.md": "Option 2 🚀\n",
};

describe("names no device can hold", () => {
	it("are told apart and made fileable as the relay suggests", () => {
		assert.equal(localNameProblem("Meeting 9:30.md"), 'has ":", which Obsidian cannot use in a file name');
		assert.equal(localNameProblem("tab\there.md"), "has a control character, which Obsidian cannot use in a file name");
		assert.equal(localNameProblem("Ink & Paper — 2027.md"), null);
		assert.equal(fileableName('a*b"c<d>e|f?g:h.md'), "a-b-c-d-e-f-g-h.md");
		assert.equal(unwritable(STUCK), 'Its name has ":", which Obsidian cannot use in a file name.');
		assert.equal(unwritable("Plans: 2027/a.md"), 'Its folder "Plans: 2027" has ":", which Obsidian cannot use in a file name.');
		assert.equal(unwritable("Plans/a.md"), null);
	});
});

describe("a relay note with a colon in its name", () => {
	it("does not stop the first connect, and is reported instead of written", async () => {
		const setup = relayWithNotes();
		addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		const { sync, files } = plugin(setup);
		await sync.start();
		await sync.idle();
		assert.equal(sync.connected, true);
		assert.deepEqual(Object.fromEntries(files.files), OTHERS);
		assert.match(sync.notSynced.get(STUCK)!, /^Its name has ":"/);
		assert.equal(sync.onRelayOnly(STUCK), true);
		assert.equal(sync.stuckEntry(STUCK)?.path, STUCK);
	});

	it("arriving after connecting is reported, and the rest keeps syncing", async () => {
		const setup = await connected();
		addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		await eventually(() => setup.sync.notSynced.has(STUCK), "the report");
		await setup.sync.idle();
		assert.deepEqual(Object.fromEntries(setup.files.files), OTHERS);
		setup.hello.change((doc: any) => (doc.content = "# Hello\n\nStill syncing.\n"));
		await eventually(() => setup.files.files.get("hello.md") === "# Hello\n\nStill syncing.\n", "an edit to another note");
	});

	it("is renamed on the relay, then downloads under its new name", async () => {
		const setup = await connected();
		const { handle } = addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		await eventually(() => setup.sync.notSynced.has(STUCK), "the report");
		assert.equal(await setup.sync.renameOnRelay(STUCK, "Meeting 9-30.md"), null);
		await eventually(() => setup.files.files.get("Test/Meeting 9-30.md") === "agenda\n", "the download");
		await setup.sync.idle();
		assert.equal(setup.sync.notSynced.size, 0);
		await eventually(async () => (await relayView(setup)).urls["Test/Meeting 9-30.md"] === handle.url, "the rename to reach the relay");
	});

	it("is not renamed to a name that is refused, taken, or not a note's", async () => {
		const setup = await connected();
		const { holder } = addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		const taken = note(setup.relay, "taken.md", "other\n");
		holder.change((doc: any) => addEntry(doc, "taken.md", "md", taken.url));
		await eventually(() => setup.sync.notSynced.has(STUCK), "the report");
		const before = await relayView(setup);
		assert.match((await setup.sync.renameOnRelay(STUCK, "Meeting 9|30.md"))!, /cannot use in a file name/);
		assert.match((await setup.sync.renameOnRelay(STUCK, "TAKEN.md"))!, /already there/);
		assert.match((await setup.sync.renameOnRelay(STUCK, "Meeting"))!, /ends in \.md/);
		assert.match((await setup.sync.renameOnRelay(STUCK, ".hidden.md"))!, /not synced/);
		assert.deepEqual((await relayView(setup)).urls, before.urls);
		assert.ok(setup.sync.notSynced.has(STUCK));
	});

	it("moves to the trash under a fileable name, numbered when taken", async () => {
		const setup = await connected();
		const { handle } = addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		await eventually(() => setup.sync.notSynced.has(STUCK), "the report");
		assert.equal(await setup.sync.trashOnRelay(STUCK), null);
		await eventually(() => setup.files.files.get("_TRASH/Test/Meeting 9-30.md") === "agenda\n", "the trashed note");
		await eventually(async () => {
			const { urls } = await relayView(setup);
			return urls["_TRASH/Test/Meeting 9-30.md"] === handle.url && urls[STUCK] === undefined;
		}, "the move to reach the relay");

		// Another with the same name, trashed after it.
		const again = note(setup.relay, "Meeting 9:30.md", "minutes\n");
		const test = (await relayView(setup)).folders["Test"];
		const testFolder = await setup.relay.find<unknown>(test as never);
		testFolder.change((doc: any) => addEntry(doc, "Meeting 9:30.md", "md", again.url));
		await eventually(() => setup.sync.notSynced.has(STUCK), "the second report");
		assert.equal(await setup.sync.trashOnRelay(STUCK), null);
		await eventually(() => setup.files.files.get("_TRASH/Test/Meeting 9-30 (2).md") === "minutes\n", "the numbered note");
		await setup.sync.idle();
		assert.equal(setup.sync.notSynced.size, 0);
	});

	it("is deleted from the relay for good, and nothing else changes", async () => {
		const setup = await connected();
		addToRelay(setup, "Test", "Meeting 9:30.md", "agenda\n");
		await eventually(() => setup.sync.notSynced.has(STUCK), "the report");
		assert.equal(await setup.sync.deleteOnRelay(STUCK), null);
		await setup.sync.idle();
		await eventually(async () => (await relayView(setup)).urls[STUCK] === undefined, "the delete to reach the relay");
		assert.deepEqual(Object.keys((await relayView(setup)).notes).sort(), Object.keys(OTHERS).sort());
		assert.equal(setup.sync.notSynced.size, 0);
		assert.deepEqual(Object.fromEntries(setup.files.files), OTHERS);
	});
});

describe("a relay folder whose name no device can hold", () => {
	it("reports its notes, and the actions act on the folder", async () => {
		const setup = await connected();
		const { holder } = addToRelay(setup, "Plans: 2027", "a.md", "first\n");
		await eventually(() => setup.sync.notSynced.has("Plans: 2027/a.md"), "the report");
		assert.match(setup.sync.notSynced.get("Plans: 2027/a.md")!, /^Its folder "Plans: 2027"/);
		assert.deepEqual(setup.sync.stuckEntry("Plans: 2027/a.md"), { path: "Plans: 2027", url: holder.url, type: "folder" });
		assert.equal(await setup.sync.renameOnRelay("Plans: 2027/a.md", "Plans- 2027"), null);
		await eventually(() => setup.files.files.get("Plans- 2027/a.md") === "first\n", "the download");
	});
});

describe("a note moved on the relay", () => {
	it("to a name no device can hold stays where it is here, and can be deleted from the list", async () => {
		const setup = await connected();
		setup.root.change((doc: any) => renameEntry(doc, setup.hello.url, "hello?.md"));
		await eventually(() => setup.sync.notSynced.has("hello?.md"), "the report");
		assert.match(setup.sync.notSynced.get("hello?.md")!, /Here it is still at hello\.md\./);
		assert.equal(setup.files.files.get("hello.md"), "# Hello\n\nFrom Claude.\n");
		assert.equal(await setup.sync.deleteOnRelay("hello?.md"), null);
		// Unedited here, so it follows the delete (T3).
		await eventually(() => !setup.files.files.has("hello.md"), "the file to go");
		assert.deepEqual(setup.files.trashed, ["hello.md"]);
	});

	it("into _TRASH, as trash_note moves it, is followed here", async () => {
		const setup = await connected();
		const trash = folder(setup.relay, "_TRASH", [["hello.md", setup.hello as DocHandle<unknown>]]);
		setup.root.change((doc: any) => {
			addEntry(doc, "_TRASH", "folder", trash.url);
			removeEntry(doc, setup.hello.url);
		});
		await eventually(() => setup.files.files.get("_TRASH/hello.md") === "# Hello\n\nFrom Claude.\n", "the move");
		assert.equal(setup.files.files.has("hello.md"), false);
	});
});

describe("a write the vault refuses for another reason", () => {
	it("is reported with the vault's own words, not retried forever", async () => {
		const setup = relayWithNotes();
		const files = new MemoryFiles();
		let attempts = 0;
		const write = files.write.bind(files);
		files.write = async (path, text, expected) => {
			if (path !== "hello.md") return write(path, text, expected);
			attempts++;
			throw new Error("No space left on device");
		};
		const { sync } = plugin(setup, { files });
		await sync.start();
		await sync.idle();
		assert.equal(sync.connected, true);
		assert.equal(sync.notSynced.get("hello.md"), "Could not be written here: No space left on device");
		assert.equal(files.files.size, 2);
		const after = attempts;
		await sync.idle();
		assert.equal(attempts, after);
	});
});
