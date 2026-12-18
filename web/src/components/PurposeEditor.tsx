import { Modal } from "@mantine/core";
import { useTranslation } from "react-i18next";
import { PurposeForm, purposeLabel } from "../forms/PurposeForm";
import { useProject } from "../state/project";
import { useUi } from "../state/ui";
import { closePopup } from "./UnsavedGuard";

/** Modal for creating (and editing) Use Cases. */
export function PurposeEditor() {
  const { t } = useTranslation();
  const target = useUi((s) => s.purposeEditor);
  const purposes = useProject((s) => s.doc?.extras.loin?.purposes ?? []);
  if (!target) return null;
  const close = () => useUi.getState().set({ purposeEditor: null });
  const existing = target.guid ? purposes.find((x) => x.guid === target.guid) : undefined;
  return (
    <Modal opened onClose={() => closePopup(close)} title={existing ? t("Edit Use Case: {{name}}", { name: purposeLabel(existing) }) : t("New Use Case")} size="xl" zIndex={300}>
      <PurposeForm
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
