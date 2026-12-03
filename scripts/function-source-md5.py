#!/usr/bin/env python3
"""Print md5 of a function's body (the text between its $$ quotes), taken from
the LAST "create [or replace] function <name>(" statement in a SQL file.

Used by the rollback tests to check that a rollback put back a function
exactly as an earlier migration defined it (compare with md5(pg_proc.prosrc)).

Usage: scripts/function-source-md5.py <file.sql> <schema.function>
"""
import hashlib
import re
import sys

path, name = sys.argv[1], sys.argv[2]
text = open(path, encoding="utf-8").read()
pattern = re.compile(
    r"^create (?:or replace )?function " + re.escape(name) + r"\(.*?^as \$\$(.*?)^\$\$;\n",
    re.S | re.M,
)
matches = list(pattern.finditer(text))
if not matches:
    sys.exit(f"{name} not found in {path}")
print(hashlib.md5(matches[-1].group(1).encode("utf-8")).hexdigest())
