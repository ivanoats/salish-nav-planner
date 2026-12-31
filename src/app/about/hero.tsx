import Image from "next/image";
import { PlannerLink } from "@/components/layout/planner-link";
import cutout from "@/assets/ferry-cutout.webp";
import photo from "@/assets/ferry.webp";
import { namePath } from "./hero-name";

/** The name sits between the photo and a cutout of the ferry, so the masts cross the letters. */
export function Hero() {
  return (
    <header className="hero">
      <div className="hero-photo">
        <div className="hero-scene">
          <Image src={photo} sizes="100vw" preload alt="A Washington State ferry crossing calm water under a bank of low fog, with treetops showing through." />
          <h1>
            <svg viewBox="0 0 3000 2000" role="img" aria-label="Salish Sea Nav Planner">
              <path d={namePath} />
            </svg>
          </h1>
          <Image src={cutout} sizes="100vw" loading="eager" alt="" />
        </div>
      </div>
      <div className="hero-content">
        <p className="intro">
          How far can you get before dinner? Plan one to seven days on Puget Sound
          and the Salish Sea around the hours you want to spend underway.
        </p>
        <div className="hero-actions">
          <PlannerLink className="hero-button">Plan a trip</PlannerLink>
          <a href="#map-key">How to read the map</a>
        </div>
        <p className="hero-notice"><strong>Not for navigation.</strong></p>
      </div>
    </header>
  );
}
