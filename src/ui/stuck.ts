// A note on SCN that was never written here, usually because its name holds
// a character a file name cannot (D5). Obsidian has no file for it, so it
// can't be renamed or deleted from there: these act on its entry on SCN.

import { App, Modal, Notice, Setting } from "obsidian";
import type { StuckNote } from "../mounts.ts";
import { fileableName } from "../schema.ts";
import type { StatusRow } from "./status.ts";

// What the status rows need from the plugin.
export interface StuckActions {
	renameOnRelay(path: string, name: string): Promise<string | null>;
	trashOnRelay(path: string): Promise<string | null>;
	deleteOnRelay(path: string): Promise<string | null>;
}

function nameOf(path: string): string {
	return path.slice(path.lastIndexOf("/") + 1);
}

function told(error: string | null) {
	if (error) new Notice(`SCN Sync: ${error}`);
}

// The row for one stuck note, with the actions when it is on SCN only.
export function stuckRow(app: App, actions: StuckActions, note: StuckNote): StatusRow {
	const { entry } = note;
	if (!entry) return { name: note.relayPath, desc: note.reason };
	// The actions change a folder when a folder's name is the problem.
	const what = entry.relayPath === note.relayPath ? "" : ` They act on the folder ${entry.relayPath}.`;
	return {
		name: note.relayPath,
		desc: `${note.reason}${what}`,
		buttons: [
			{
				text: "Rename on SCN…",
				onClick: async () => {
					const name = await new RenameOnRelayModal(app, entry.relayPath, (name) => actions.renameOnRelay(note.path, name)).ask();
					if (name) new Notice(`SCN Sync: renamed to ${name}.`);
				},
			},
			{
				text: "Move to trash",
				onClick: async () => told(await actions.trashOnRelay(note.path)),
			},
			{
				text: "Delete permanently",
				warning: true,
				onClick: async () => {
					if (await new DeleteOnRelayModal(app, entry.relayPath, entry.folder).ask()) told(await actions.deleteOnRelay(note.path));
				},
			},
		],
	};
}

// A new name for an entry on SCN, offered as the old one made fileable.
// Resolves to the name it was given, or null when cancelled.
export class RenameOnRelayModal extends Modal {
	private relayPath: string;
	private rename: (name: string) => Promise<string | null>;
	private answer: (name: string | null) => void = () => {};
	private answered = false;

	constructor(app: App, relayPath: string, rename: (name: string) => Promise<string | null>) {
		super(app);
		this.relayPath = relayPath;
		this.rename = rename;
	}

	ask(): Promise<string | null> {
		return new Promise((resolve) => {
			this.answer = resolve;
			this.open();
		});
	}

	private finish(name: string | null) {
		if (this.answered) return;
		this.answered = true;
		this.answer(name);
		this.close();
	}

	onOpen() {
		const { contentEl } = this;
		const old = nameOf(this.relayPath);
		let name = fileableName(old);
		this.setTitle("Rename on SCN");
		contentEl.createEl("p", { text: `${this.relayPath} is renamed on SCN, for every device and for Claude.` });
		const error = contentEl.createEl("p", { cls: "mod-warning" });
		new Setting(contentEl).setName("New name").addText((t) => {
			t.setValue(name).onChange((value) => (name = value));
			t.inputEl.addEventListener("keydown", (e) => {
				if (e.key === "Enter") void submit();
			});
			window.setTimeout(() => t.inputEl.select(), 0);
		});
		const submit = async () => {
			const problem = await this.rename(name);
			if (problem === null) this.finish(name.trim());
			else error.setText(problem);
		};
		new Setting(contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(null)))
			.addButton((b) =>
				b
					.setButtonText("Rename")
					.setCta()
					.onClick(() => void submit()),
			);
	}

	onClose() {
		this.contentEl.empty();
		this.finish(null);
	}
}

// Delete for good, asked first. Move to trash is the undoable choice.
export class DeleteOnRelayModal extends Modal {
	private relayPath: string;
	private folder: boolean;
	private answer: (yes: boolean) => void = () => {};
	private answered = false;

	constructor(app: App, relayPath: string, folder: boolean) {
		super(app);
		this.relayPath = relayPath;
		this.folder = folder;
	}

	ask(): Promise<boolean> {
		return new Promise((resolve) => {
			this.answer = resolve;
			this.open();
		});
	}

	private finish(yes: boolean) {
		if (this.answered) return;
		this.answered = true;
		this.answer(yes);
		this.close();
	}

	onOpen() {
		const { contentEl } = this;
		this.setTitle("Delete permanently?");
		contentEl.createEl("p", {
			text: this.folder
				? `The folder ${this.relayPath} and everything in it go from SCN, for every device and for Claude.`
				: `${this.relayPath} goes from SCN, for every device and for Claude.`,
		});
		contentEl.createEl("p", { text: "This can't be undone here. Move to trash keeps it in _TRASH instead." });
		new Setting(contentEl)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.finish(false)))
			.addButton((b) =>
				b
					.setButtonText("Delete")
					.setDestructive()
					.onClick(() => this.finish(true)),
			);
	}

	onClose() {
		this.contentEl.empty();
		this.finish(false);
	}
}
