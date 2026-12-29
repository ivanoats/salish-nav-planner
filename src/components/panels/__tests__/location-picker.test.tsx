import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { Location } from "@/domain/location";
import { LocationPicker } from "../location-picker";

const port = (slug: string, name: string): Location => ({ slug, name, region: "US", lat: 48, lon: -123 });
const locations = [port("bellingham", "Bellingham"), port("roche", "Roche Harbor")];

// jsdom has none, and the open list uses it to follow the box.
vi.stubGlobal("ResizeObserver", class {
  observe() {}
  unobserve() {}
  disconnect() {}
});

let root: Root | undefined;
afterEach(async () => {
  await act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

/** Server HTML in the page, touched by the user, and only then hydrated. */
const hydrateAfter = async (early: (input: HTMLInputElement) => void) => {
  const picker = <LocationPicker label="Start" locations={locations} value={null} onChange={vi.fn()} />;
  const container = document.body.appendChild(document.createElement("div"));
  container.innerHTML = renderToString(picker);
  const input = container.querySelector("input") as HTMLInputElement;
  early(input);
  await act(async () => {
    root = hydrateRoot(container, picker);
  });
  return input;
};

const names = () => screen.queryAllByRole("option").map(({ textContent }) => textContent);

it("offers matches for text typed before hydration", async () => {
  const input = await hydrateAfter((box) => {
    box.focus();
    box.value = "Bell";
  });

  await waitFor(() => expect(input.getAttribute("aria-expanded")).toBe("true"));
  expect(input.value).toBe("Bell");
  expect(names()).toEqual(["Bellingham"]);
});

it("responds to typing in a box focused before hydration", async () => {
  const input = await hydrateAfter((box) => box.focus());
  expect(input.getAttribute("aria-expanded")).toBe("false");

  await act(async () => {
    fireEvent.change(input, { target: { value: "Roche" } });
  });

  await waitFor(() => expect(input.getAttribute("aria-expanded")).toBe("true"));
  expect(names()).toEqual(["Roche Harbor"]);
});

it("stays closed when nobody touched it", async () => {
  const input = await hydrateAfter(() => {});
  expect(input.getAttribute("aria-expanded")).toBe("false");
});

const frames = () => act(() => new Promise<void>((done) => {
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done())));
}));

const pickBellingham = async () => {
  const input = await hydrateAfter((box) => {
    box.focus();
    box.value = "Bell";
  });
  await act(async () => {
    fireEvent.click(await screen.findByRole("option", { name: "Bellingham" }));
  });
  return input;
};

it("leaves the focus in the next box after a pick", async () => {
  const next = document.body.appendChild(document.createElement("input"));
  await pickBellingham();
  act(() => next.focus());

  await frames();
  expect(document.activeElement).toBe(next);
});

it("keeps the focus after a pick when the user stays", async () => {
  const input = await pickBellingham();
  await frames();
  expect(document.activeElement).toBe(input);
});
