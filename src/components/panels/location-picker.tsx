"use client";

import { Combobox, createListCollection } from "@ark-ui/react/combobox";
import { useFilter } from "@ark-ui/react/locale";
import { Portal } from "@ark-ui/react/portal";
import { useMemo, useState } from "react";
import { css } from "styled-system/css";
import type { Location } from "@/domain/location";

interface LocationPickerProps {
  readonly label: string;
  readonly locations: readonly Location[];
  readonly value: string | null;
  readonly onChange: (slug: string | null) => void;
}

const REGION_LABEL: Record<Location["region"], string> = {
  US: "United States",
  CA: "Canada",
};

const byName = (locations: readonly Location[]) =>
  [...locations].sort((a, b) => a.name.localeCompare(b.name));

export function LocationPicker({ label, locations, value, onChange }: LocationPickerProps) {
  const { contains } = useFilter({ sensitivity: "base" });
  const [visibleItems, setVisibleItems] = useState<Location[]>(() => byName(locations));

  const collection = useMemo(
    () =>
      createListCollection<Location>({
        items: visibleItems,
        itemToString: (item) => item.name,
        itemToValue: (item) => item.slug,
        groupBy: (item) => REGION_LABEL[item.region],
      }),
    [visibleItems]
  );

  return (
    <Combobox.Root
      collection={collection}
      value={value !== null ? [value] : []}
      onValueChange={(details) => onChange(details.value[0] ?? null)}
      onInputValueChange={(details) => {
        const filtered =
          details.inputValue === ""
            ? locations
            : locations.filter((location) => contains(location.name, details.inputValue));
        setVisibleItems(byName(filtered));
      }}
      className={css({ display: "flex", flexDirection: "column", gap: "2", width: "100%" })}
    >
      <Combobox.Label className={css({ fontSize: "bodySm", lineHeight: "bodySm", fontWeight: "500", color: "ink.muted" })}>
        {label}
      </Combobox.Label>
      <Combobox.Control
        className={css({
          display: "flex",
          alignItems: "center",
          borderWidth: "1px",
          borderColor: "border.control",
          borderRadius: "sm",
          backgroundColor: "surface.200",
          paddingX: "3",
          minHeight: "44px",
          // The input inside drops its own outline, so the whole field shows it.
          _focusWithin: {
            outline: "2px solid",
            outlineColor: "focusRing",
            outlineOffset: "1px",
          },
        })}
      >
        <Combobox.Input
          placeholder="Search a harbor, marina, or point…"
          className={css({
            flex: "1",
            fontSize: "bodySm", lineHeight: "bodySm",
            outline: "none",
            backgroundColor: "transparent",
            _placeholder: { color: "ink.placeholder", opacity: "1" },
          })}
        />
        <Combobox.ClearTrigger
          aria-label={`Clear ${label}`}
          className={css({ minWidth: "24px", minHeight: "24px", color: "ink.muted", cursor: "pointer" })}
        >
          ×
        </Combobox.ClearTrigger>
      </Combobox.Control>
      <Portal>
        <Combobox.Positioner>
          <Combobox.Content
            className={css({
              backgroundColor: "surface.200",
              borderWidth: "1px",
              borderColor: "border",
              borderRadius: "md",
              boxShadow: "sm",
              maxHeight: "288px",
              overflowY: "auto",
              zIndex: 50,
              paddingY: "1",
            })}
          >
            {collection.group().map(([region, items]) => (
              <Combobox.ItemGroup key={region}>
                <Combobox.ItemGroupLabel
                  className={css({
                    fontSize: "label", lineHeight: "label",
                    fontWeight: "600",
                    color: "ink.muted",
                    paddingX: "3",
                    paddingY: "1",
                    textTransform: "uppercase",
                  })}
                >
                  {region}
                </Combobox.ItemGroupLabel>
                {items.map((item) => (
                  <Combobox.Item
                    key={item.slug}
                    item={item}
                    className={css({
                      paddingX: "3",
                      paddingY: "2",
                      fontSize: "bodySm", lineHeight: "bodySm",
                      cursor: "pointer",
                      _highlighted: { backgroundColor: "accent", color: "accent.ink" },
                    })}
                  >
                    <Combobox.ItemText>{item.name}</Combobox.ItemText>
                  </Combobox.Item>
                ))}
              </Combobox.ItemGroup>
            ))}
            <Combobox.Empty
              className={css({ paddingX: "3", paddingY: "2", fontSize: "bodySm", lineHeight: "bodySm", color: "ink.muted" })}
            >
              No matches
            </Combobox.Empty>
          </Combobox.Content>
        </Combobox.Positioner>
      </Portal>
    </Combobox.Root>
  );
}
