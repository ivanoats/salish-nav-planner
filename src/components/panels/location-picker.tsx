"use client";

import { Combobox, createListCollection, useComboboxContext } from "@ark-ui/react/combobox";
import { useFilter } from "@ark-ui/react/locale";
import { Portal } from "@ark-ui/react/portal";
import { useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type RefObject } from "react";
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

/**
 * Picks up focus and typing from before the page hydrated.
 *
 * The server sends a working text box, but the combobox only learns of events
 * after React attaches. Without this it thinks the box is not focused, and
 * ignores everything typed until the user leaves the box and comes back.
 */
function CatchEarlyTyping({ inputRef }: { readonly inputRef: RefObject<HTMLInputElement | null> }) {
  const combobox = useComboboxContext();
  const atHydration = useRef(combobox);

  useEffect(() => {
    const input = inputRef.current;
    if (input === null || document.activeElement !== input) return;
    const { inputValue, setInputValue, setOpen } = atHydration.current;
    // React listens for focusin, which the browser sent before it was ready.
    input.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
    if (input.value === inputValue) return;
    setInputValue(input.value);
    setOpen(true);
  }, [inputRef]);

  return null;
}

/**
 * Lets the user move on as soon as they have picked.
 *
 * Zag refocuses the box one frame after its list closes, even if the user is
 * already in the next box, and then their typing lands in the wrong one. Zag
 * 1.50 leaves the focus alone in that case, so this can go once we upgrade.
 */
const useKeepNextFocus = () => {
  const closing = useRef(false);

  const onOpenChange = ({ open }: { readonly open: boolean }) => {
    if (open) return;
    closing.current = true;
    // The first frame is the one in which Zag takes the focus.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      closing.current = false;
    }));
  };
  const onFocus = ({ relatedTarget }: ReactFocusEvent) => {
    if (closing.current && relatedTarget instanceof HTMLElement) {
      relatedTarget.focus({ preventScroll: true });
    }
  };
  return { onOpenChange, onFocus };
};

export function LocationPicker({ label, locations, value, onChange }: LocationPickerProps) {
  const { contains } = useFilter({ sensitivity: "base" });
  const [visibleItems, setVisibleItems] = useState<Location[]>(() => byName(locations));

  const inputRef = useRef<HTMLInputElement>(null);
  const { onOpenChange, onFocus } = useKeepNextFocus();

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
      onOpenChange={onOpenChange}
      onInputValueChange={(details) => {
        const filtered =
          details.inputValue === ""
            ? locations
            : locations.filter((location) => contains(location.name, details.inputValue));
        setVisibleItems(byName(filtered));
      }}
      className={css({ display: "flex", flexDirection: "column", gap: "2", width: "100%" })}
    >
      <CatchEarlyTyping inputRef={inputRef} />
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
          _focusWithin: {
            outline: "2px solid",
            outlineColor: "focusRing",
            outlineOffset: "1px",
          },
        })}
      >
        <Combobox.Input
          ref={inputRef}
          onFocus={onFocus}
          type="text"
          inputMode="search"
          placeholder="Search a harbor, marina, or point…"
          className={css({
            flex: "1",
            fontSize: "bodySm", lineHeight: "bodySm",
            minWidth: "0",
            minHeight: "42px",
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
              No matches. Try part of the name.
            </Combobox.Empty>
          </Combobox.Content>
        </Combobox.Positioner>
      </Portal>
    </Combobox.Root>
  );
}
