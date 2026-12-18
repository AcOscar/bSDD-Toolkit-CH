import { ActionIcon, Button, Group, Stack, Table, Text, Textarea, Tooltip } from "@mantine/core";
import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { PurposeRole } from "../types";

export interface PurposeRolesEditorProps {
  roles: PurposeRole[];
  onChange: (next: PurposeRole[]) => void;
}

export function PurposeRolesEditor({ roles, onChange }: PurposeRolesEditorProps) {
  const { t } = useTranslation();
  const [role, setRole] = useState("");
  const [responsibilities, setResponsibilities] = useState("");

  const canAdd = !!role.trim() || !!responsibilities.trim();

  const add = () => {
    if (!canAdd) return;
    onChange([...roles, { role: role.trim(), responsibilities: responsibilities.trim() }]);
    setRole("");
    setResponsibilities("");
  };

  const update = (i: number, patch: Partial<PurposeRole>) => {
    const next = roles.slice();
    next[i] = { ...next[i], ...patch };
    onChange(next);
  };

  const remove = (i: number) => {
    onChange(roles.filter((_, idx) => idx !== i));
  };

  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= roles.length) return;
    const next = roles.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };

  return (
    <div className="av-editor">
      <Group gap="xs" mb="sm" align="flex-start" wrap="wrap">
        <Textarea
          placeholder={t("Role")}
          aria-label={t("Role")}
          value={role}
          onChange={(e) => setRole(e.currentTarget.value)}
          autosize
          minRows={1}
          maxRows={4}
          style={{ flex: "0 1 220px", minWidth: 160 }}
        />
        <Textarea
          placeholder={t("Responsibilities")}
          aria-label={t("Responsibilities")}
          value={responsibilities}
          onChange={(e) => setResponsibilities(e.currentTarget.value)}
          autosize
          minRows={1}
          maxRows={6}
          style={{ flex: "1 1 320px", minWidth: 220 }}
        />
        <Button leftSection={<IconPlus size={16} />} onClick={add} disabled={!canAdd}>
          {t("Add")}
        </Button>
      </Group>

      <Group justify="space-between" mb={6}>
        <Text size="sm" c="dimmed">{t("{{n}} roles", { n: roles.length })}</Text>
      </Group>

      <div className="av-table-wrap">
        <Table className="av-table" verticalSpacing={0} horizontalSpacing={0} highlightOnHover stickyHeader>
          <Table.Thead>
            <Table.Tr>
              <Table.Th style={{ width: 220 }}>{t("Role")}</Table.Th>
              <Table.Th>{t("Responsibilities")}</Table.Th>
              <Table.Th w={96} />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {roles.map((item, i) => (
              <Table.Tr key={i}>
                <Table.Td style={{ verticalAlign: "top" }}>
                  <Textarea
                    variant="unstyled"
                    size="sm"
                    autosize
                    minRows={1}
                    maxRows={8}
                    value={item.role}
                    placeholder={t("Role")}
                    onChange={(e) => update(i, { role: e.currentTarget.value })}
                    styles={{ input: { padding: "6px 8px", fontWeight: 500 } }}
                  />
                </Table.Td>
                <Table.Td style={{ verticalAlign: "top" }}>
                  <Textarea
                    variant="unstyled"
                    size="sm"
                    autosize
                    minRows={1}
                    maxRows={12}
                    value={item.responsibilities}
                    placeholder={t("Responsibilities")}
                    onChange={(e) => update(i, { responsibilities: e.currentTarget.value })}
                    styles={{ input: { padding: "6px 8px" } }}
                  />
                </Table.Td>
                <Table.Td style={{ verticalAlign: "top", paddingTop: 4 }}>
                  <Group gap={2} wrap="nowrap" justify="flex-end" pr={4}>
                    <Tooltip label={t("Move up")}>
                      <ActionIcon size="sm" variant="subtle" aria-label={t("Move up")} disabled={i === 0} onClick={() => move(i, -1)}>
                        <IconArrowUp size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("Move down")}>
                      <ActionIcon size="sm" variant="subtle" aria-label={t("Move down")} disabled={i === roles.length - 1} onClick={() => move(i, 1)}>
                        <IconArrowDown size={14} />
                      </ActionIcon>
                    </Tooltip>
                    <Tooltip label={t("Remove")}>
                      <ActionIcon size="sm" variant="subtle" color="red" aria-label={t("Remove")} onClick={() => remove(i)}>
                        <IconTrash size={14} />
                      </ActionIcon>
                    </Tooltip>
                  </Group>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
        {roles.length === 0 && (
          <Stack align="center" gap={4} p="lg">
            <Text size="sm" c="dimmed">{t("No roles defined yet.")}</Text>
            <Text size="xs" c="dimmed">{t("Add roles and their responsibilities for this use case.")}</Text>
          </Stack>
        )}
      </div>
    </div>
  );
}
