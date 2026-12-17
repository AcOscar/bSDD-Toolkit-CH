import { Modal } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { ProcessForm } from "../forms/ProcessForm";
import { useProject } from "../state/project";
import { useUi } from "../state/ui";
import { closePopup } from "./UnsavedGuard";

/** Modal for creating (and editing) Processes. */
export function ProcessEditor() {
  const { t } = useTranslation();
  const target = useUi((s) => s.processEditor);
  const processes = useProject((s) => s.doc?.extras.processes ?? []);
  if (!target) return null;
  const close = () => useUi.getState().set({ processEditor: null });
  const existing = target.guid ? processes.find((x) => x.guid === target.guid) : undefined;
  return (
    <Modal opened onClose={() => closePopup(close)} title={existing ? t("Edit Process: {{name}}", { name: existing.name }) : t("New Process")} size="xl" zIndex={300}>
      <ProcessForm
        key={target.guid ?? "new"}
        guid={target.guid}
        onCancel={() => closePopup(close)}
        onDone={(guid, created) => {
          if (created) target.onCreated?.(guid);
          close();
        }}
      />
    </Modal>
  );
}
