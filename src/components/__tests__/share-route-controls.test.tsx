import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedTripState } from "@/application/shareable-trip-url";
import {
  SharedTripWarning,
  ShareRouteControls,
} from "../panels/share-route-controls";
import {
  canonicalSharedTripUrl,
  useShareableTripUrl,
} from "../use-shareable-trip-url";

const sharedTrip: SharedTripState = {
  version: 1,
  days: 2,
  minHours: 3,
  maxHours: 8,
  speedKnots: 6,
  startSlug: "home",
  firstDestinationSlug: "first",
  startDate: "2026-08-24",
  departureMinutes: 480,
  mastHeightFeet: 50,
  draftFeet: 6,
  windAware: true,
  squareLanes: false,
  roundTrip: false,
  customEndSlug: null,
  stopSlugs: ["home", "first", "auto"],
  pinnedDays: [],
};

beforeEach(() => {
  window.history.replaceState({}, "", "/?campaign=summer#map");
  vi.restoreAllMocks();
});

afterEach(() => {
  Object.defineProperty(navigator, "share", {
    configurable: true,
    value: undefined,
  });
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: undefined,
  });
});

describe("shared trip URL synchronization", () => {
  it("builds one canonical absolute URL at the current path", () => {
    const url = canonicalSharedTripUrl(
      "https://example.test/cruise?campaign=summer#map",
      sharedTrip
    );

    expect(url).toBe(
      "https://example.test/cruise?" +
        "v=2&s=home.first.auto&d=2026-08-24&t=480&a=3&b=8&k=6&m=50&f=6&w=1"
    );
  });

  it("replaces the current URL without adding history or repeating the same write", () => {
    const replaceState = vi.spyOn(window.history, "replaceState");
    const historyLength = window.history.length;
    const { rerender } = renderHook(
      ({ state }) => useShareableTripUrl(state, false),
      { initialProps: { state: sharedTrip as SharedTripState | null } }
    );

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(window.location.search).toContain("v=2");
    expect(window.history.length).toBe(historyLength);

    rerender({ state: { ...sharedTrip } });
    expect(replaceState).toHaveBeenCalledTimes(1);
  });

  it("clears its canonical parameters if the plotted trip is removed", () => {
    const { rerender } = renderHook(
      ({ state }) => useShareableTripUrl(state, false),
      { initialProps: { state: sharedTrip as SharedTripState | null } }
    );

    rerender({ state: null });

    expect(window.location.search).toBe("");
  });

  it("removes malformed planner parameters when no valid trip could load", () => {
    window.history.replaceState({}, "", "/?v=99&days=nope&campaign=summer");
    const replaceState = vi.spyOn(window.history, "replaceState");

    renderHook(() => useShareableTripUrl(null, true));

    expect(replaceState).toHaveBeenCalledTimes(1);
    expect(window.location.search).toBe("?campaign=summer");
  });

  it("clears malformed compact fields and preserves unrelated query parameters", () => {
    window.history.replaceState({}, "", "/?v=2&s=unknown&p=1&start=other&campaign=summer");

    renderHook(() => useShareableTripUrl(null, true));

    expect(window.location.search).toBe("?start=other&campaign=summer");
  });
});

describe("ShareRouteControls", () => {
  it("adds Share after hydration without replacing server-rendered controls", async () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<ShareRouteControls state={sharedTrip} />);
    const serverCopyButton = container.querySelector("button");
    expect(serverCopyButton?.textContent).toBe("Copy link");
    Object.defineProperty(navigator, "share", { configurable: true, value: vi.fn() });
    const onRecoverableError = vi.fn();
    let root: ReturnType<typeof hydrateRoot> | undefined;
    try {
      await act(() => {
        root = hydrateRoot(container, <ShareRouteControls state={sharedTrip} />, {
          onRecoverableError,
        });
      });

      expect(onRecoverableError).not.toHaveBeenCalled();
      expect([...container.querySelectorAll("button")].map((button) => button.textContent))
        .toEqual(["Share", "Copy link"]);
      expect(container.querySelectorAll("button")[1]).toBe(serverCopyButton);
    } finally {
      await act(() => root?.unmount());
    }
  });

  it("shows a visible alert when an incoming shared link is malformed", () => {
    render(
      <SharedTripWarning
        issues={[
          {
            code: "unsupported-version",
            parameter: "v",
            message: "Shared trip version is not supported.",
          },
        ]}
      />
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "This shared link couldn’t be loaded."
    );
  });

  it("copies the canonical URL and announces success", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    render(<ShareRouteControls state={sharedTrip} />);
    expect(screen.queryByRole("button", { name: "Share" })).toBeNull();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await writeText.mock.results[0]?.value;
    });

    expect(writeText).toHaveBeenCalledWith(
      canonicalSharedTripUrl(window.location.href, sharedTrip)
    );
    expect(screen.getByRole("status").textContent).toBe("Link copied.");
  });

  it("announces a clipboard failure without claiming success", async () => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
    });
    render(<ShareRouteControls state={sharedTrip} />);

    fireEvent.click(screen.getByRole("button", { name: "Copy link" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Couldn’t complete that action. Copy the link from the address bar."
      )
    );
  });

  it("uses the native share sheet and announces success when share is available", async () => {
    const share = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    render(<ShareRouteControls state={sharedTrip} />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Share" }));
      await share.mock.results[0]?.value;
    });

    expect(share).toHaveBeenCalledWith(
      expect.objectContaining({ url: canonicalSharedTripUrl(window.location.href, sharedTrip) })
    );
    expect(screen.getByRole("status").textContent).toBe("Share sheet opened.");
  });

  it("does not announce an error when the user cancels the share sheet", async () => {
    const abortError = new DOMException("Share cancelled", "AbortError");
    const share = vi.fn(() => Promise.reject(abortError));
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    render(<ShareRouteControls state={sharedTrip} />);

    fireEvent.click(screen.getByRole("button", { name: "Share" }));

    await waitFor(() => expect(share).toHaveBeenCalled());
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("announces an error when the share sheet fails for a non-abort reason", async () => {
    const share = vi.fn(() => Promise.reject(new Error("share failed")));
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: share,
    });
    render(<ShareRouteControls state={sharedTrip} />);

    fireEvent.click(screen.getByRole("button", { name: "Share" }));

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Couldn’t complete that action. Copy the link from the address bar."
      )
    );
  });
});
