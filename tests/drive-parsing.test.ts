import { describe, expect, it } from "vitest";
import { extractFolderId, parseTrackFilename } from "@/lib/drive";
import { cleanTrackTitle, formatTrackTitle } from "@/lib/trackDisplay";

describe("Track filename parsing, Unicode handling, and Clean Titles", () => {
  it("parses artist and title including Mandarin Unicode characters", () => {
    expect(parseTrackFilename("Bernadya - Ambang Pintu (Official Video).mp3")).toEqual({
      artist: "Bernadya",
      title: "Ambang Pintu (Official Video)",
    });

    expect(parseTrackFilename("周杰倫 - 晴天.mp3")).toEqual({
      artist: "周杰倫",
      title: "晴天",
    });

    expect(parseTrackFilename("林俊傑 — 修煉愛情 (Live).m4a")).toEqual({
      artist: "林俊傑",
      title: "修煉愛情 (Live)",
    });

    expect(parseTrackFilename("Solo_Instrumental_Track.flac")).toEqual({
      artist: "Google Drive",
      title: "Solo Instrumental Track",
    });
  });

  it("extracts folder IDs cleanly from Drive sharing URLs or raw IDs", () => {
    expect(
      extractFolderId(
        "https://drive.google.com/drive/folders/1rZ-DBwe9pJo7_qWR2OwQXHVlkkwB9Dal?usp=sharing"
      )
    ).toBe("1rZ-DBwe9pJo7_qWR2OwQXHVlkkwB9Dal");

    expect(extractFolderId("1rZ-DBwe9pJo7_qWR2OwQXHVlkkwB9Dal")).toBe(
      "1rZ-DBwe9pJo7_qWR2OwQXHVlkkwB9Dal"
    );
  });

  it("strips YouTube video noise while keeping Acoustic, Live, and feat tags", () => {
    expect(cleanTrackTitle("Ambang Pintu (Official Video)")).toBe("Ambang Pintu");
    expect(cleanTrackTitle("Menyenangkan Mengenalmu (Official Lyric Video)")).toBe(
      "Menyenangkan Mengenalmu"
    );
    expect(cleanTrackTitle("Terlintas [Official Music Video]")).toBe("Terlintas");
    expect(cleanTrackTitle("Berlari (Acoustic)")).toBe("Berlari (Acoustic)");
    expect(cleanTrackTitle("Rewrite The Stars [from The Greatest Showman Reimagined]")).toBe(
      "Rewrite The Stars [from The Greatest Showman Reimagined]"
    );
    expect(formatTrackTitle("Ambang Pintu (Official Video)", false)).toBe(
      "Ambang Pintu (Official Video)"
    );
  });
});
