"""Exercise the installed UIPro commands without changing the checkout or installing components."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
COPIES = (".agents/skills", ".claude/skills", ".gemini/skills", ".github/prompts")
NODE = shutil.which("node")


class AgentHelpers(unittest.TestCase):
    def setUp(self):
        sandbox = tempfile.TemporaryDirectory()
        self.addCleanup(sandbox.cleanup)
        self.parent = Path(sandbox.name).resolve()
        self.project = self.parent / "project"
        self.project.mkdir()
        (self.project / "link").symlink_to(self.parent, target_is_directory=True)

    def command(self, script, *args, ok=True, node=False):
        env = {**os.environ, "PYTHONDONTWRITEBYTECODE": "1"}
        if node:
            env["PATH"] = ""
        result = subprocess.run(
            [NODE if node else sys.executable, script, *args],
            cwd=self.project, env=env, capture_output=True, text=True, timeout=20,
        )
        self.assertEqual(result.returncode == 0, ok, (script, args, result.stdout, result.stderr))
        return result.stdout

    def copy_scripts(self, root, skill):
        relative = Path(root) / skill / "scripts"
        dest = self.project / relative
        dest.mkdir(parents=True, exist_ok=True)
        for script in (ROOT / relative).iterdir():
            if script.suffix in (".py", ".cjs"):
                shutil.copyfile(script, dest / script.name)
        return dest

    def test_slide_paths_and_legacy_validator(self):
        for directory in (self.parent, self.project):
            (directory / "deck.json").write_text('{"slides": []}')
            (directory / "valid.html").write_text('<link href="design-tokens.css">')
        for root in COPIES:
            with self.subTest(root=root):
                scripts = self.copy_scripts(root, "design-system")
                generate = scripts / "generate-slide.py"
                deck = self.project / root / "out.html"
                self.command(generate, "-j", "deck.json", "-o", deck)
                self.assertTrue(deck.is_file())
                for prefix in ("..", "link", str(self.parent)):
                    self.command(generate, "-j", f"{prefix}/deck.json", "-o", deck, ok=False)
                    self.command(generate, "-j", "deck.json", "-o", f"{prefix}/out.html", ok=False)
                    self.assertFalse((self.parent / "out.html").exists())
                self.command(generate, "-j", "deck.json", "-o", "deck.json", ok=False)
                slides = self.project / "assets/designs/slides"
                slides.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(self.project / "valid.html", slides / "sample.html")
                output = self.command(scripts / "slide-token-validator.py", "--verbose")
                self.assertIn("SLIDES: 1/1 passed", output)
                for name in ("html-token-validator.py", "slide-token-validator.py"):
                    validate = scripts / name
                    self.command(validate, "valid.html")
                    self.command(validate, "../valid.html", ok=False)
                    self.command(validate, "link/valid.html", ok=False)
                    self.command(validate, "--unknown", ok=False)

    def test_component_names(self):
        (self.project / "components.json").write_text("{}")
        for root in COPIES:
            with self.subTest(root=root):
                install = ROOT / root / "ui-styling/scripts/shadcn_add.py"
                output = self.command(install, "--dry-run", "button", "alert-dialog")
                self.assertIn("add -- button alert-dialog", output)
                overwrite = self.command(install, "--dry-run", "--overwrite", "button")
                self.assertIn("add --overwrite -- button", overwrite)
                self.command(install, "--dry-run", "--project-root", "link", "button", ok=False)
                for invalid in ("--all", "--overwrite", "two words", "../file", "https://example.org/card"):
                    self.command(install, "--dry-run", "--", "button", invalid, ok=False)

    def test_persistence_stays_in_workspace(self):
        for root in COPIES:
            with self.subTest(root=root):
                search = ROOT / root / "ui-ux-pro-max/scripts/search.py"
                args = ["dashboard", "--design-system", "--persist", "-p", "Test", "--output-dir"]
                self.command(search, *args, root)
                self.assertTrue((self.project / root / "design-system/test/MASTER.md").is_file())
                for target in ("..", "link", self.parent):
                    self.command(search, *args, target, ok=False)
                pages = self.project / root / "design-system/test/pages"
                pages.rmdir()
                pages.symlink_to(self.parent, target_is_directory=True)
                self.command(search, *args, root, "--page", "Home", ok=False)
                self.assertFalse((self.parent / "home.md").exists())
                self.assertFalse((self.parent / "design-system").exists())

    def test_brand_sync_uses_running_node(self):
        (self.project / "docs").mkdir()
        (self.project / "docs/brand-guidelines.md").write_text("| Primary Blue | #2563EB |")
        (self.project / "assets").mkdir()
        css = self.project / "assets/design-tokens.css"
        for root in COPIES:
            with self.subTest(root=root):
                self.copy_scripts(root, "design-system")
                brand = self.copy_scripts(root, "brand")
                self.command(brand / "sync-brand-to-tokens.cjs", node=True)
                self.assertIn(":root", css.read_text())
                css.unlink()


if __name__ == "__main__":
    unittest.main()
