import { App, Modal, Setting } from "obsidian";
import type ScnSync from "../main.ts";
import { stuckRow } from "./stuck.ts";

export interface StatusButton {
	text: string;
	onClick: () => unknown;
	// Drawn as a destructive action.
	warning?: boolean;
}

export interface StatusRow {
	name: string;
	desc: string;
	buttons?: StatusButton[];
}

// What syncs and what does not, for the settings tab and the status modal.
export function statusRows(plugin: ScnSync): StatusRow[] {
	const { mounts } = plugin;
	const last = plugin.lastSynced ? `Last up to date at ${new Date(plugin.lastSynced).toLocaleTimeString()}.` : "Not up to date yet since Obsidian started.";
	const rows: StatusRow[] = [{ name: plugin.statusText(), desc: last }];
	if (plugin.gone) {
		rows.push({ name: "SCN Sync needs an update", desc: "This version of SCN Sync no longer works with SCN Notes. Update it under Settings, Community plugins." });
	} else if (plugin.sunset) {
		rows.push({ name: "SCN Sync needs an update", desc: `${plugin.sunsetLine()} Update it under Settings, Community plugins.` });
	}
	if (!mounts) return rows;
	const guarding = mounts.guarding();
	if (guarding > 0) {
		rows.push({
			name: `${guarding} notes missing here`,
			desc: "Nothing is sent about them until you answer whether to delete them on SCN or download them again.",
		});
	}
	if (mounts.vaultProblem()) {
		const page = plugin.notesPage();
		rows.push({
			name: "Several notes are not available from SCN",
			desc: "Their files stay here and can be edited. Check the workspace on Corliss's Notes page.",
			buttons: page ? [{ text: "Open Notes page", onClick: () => window.open(page) }] : undefined,
		});
	}
	// By relay path, with the actions on SCN for a note never written here.
	for (const note of mounts.notSynced()) rows.push(stuckRow(plugin.app, plugin, note));
	// M10. On this device only, with the one move that makes it sync.
	const into = mounts.privateFolder();
	for (const path of mounts.outside()) {
		rows.push({
			name: path,
			desc: "In no SCN workspace. Stays on this device.",
			buttons: into ? [{ text: `Move to ${into}`, onClick: () => plugin.moveIntoPrivate([path]) }] : undefined,
		});
	}
	for (const path of mounts.unsent()) rows.push({ name: path, desc: "Only here so far. Waiting to upload." });
	for (const line of mounts.skipped()) rows.push({ name: "Left out", desc: line });
	return rows;
}

function renderStatus(el: HTMLElement, plugin: ScnSync, redraw: () => void) {
	for (const { name, desc, buttons } of statusRows(plugin)) {
		const row = new Setting(el).setName(name).setDesc(desc);
		for (const button of buttons ?? []) {
			row.addButton((b) => {
				b.setButtonText(button.text).onClick(async () => {
					await button.onClick();
					redraw();
				});
				if (button.warning) b.setDestructive();
			});
		}
	}
}

export class StatusModal extends Modal {
	private plugin: ScnSync;

	constructor(app: App, plugin: ScnSync) {
		super(app);
		this.plugin = plugin;
	}

	onOpen() {
		this.contentEl.empty();
		this.setTitle("SCN Sync");
		const paths = Object.values(this.plugin.settings.mounts).map((record) => record.path).sort();
		if (paths.length) this.contentEl.createEl("p", { text: `Syncing ${paths.join(", ")}.` });
		renderStatus(this.contentEl, this.plugin, () => this.onOpen());
	}

	onClose() {
		this.contentEl.empty();
	}
}
