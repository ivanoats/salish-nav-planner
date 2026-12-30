#!/usr/bin/env python3
"""
Slide Token Validator (Legacy Wrapper)
Now delegates to html-token-validator.py for unified HTML validation.

For new usage, prefer:
  python html-token-validator.py --type slides
  python html-token-validator.py --type infographics
  python html-token-validator.py                       # All HTML assets
"""

from importlib import import_module


if __name__ == "__main__":
    # Use the same argument parser and path checks, without forwarding argv
    # to a subprocess. The legacy command defaults to slides only.
    import_module("html-token-validator").main(default_type="slides")
