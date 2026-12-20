#!/usr/bin/env python3
"""Skip repeat validation only for a reviewed PR's exact tree or an unchanged scheduled suite."""
import json
import os
import subprocess
import sys


def api(path):
    return json.loads(subprocess.check_output(
        ["gh", "api", "repos/" + os.environ["GITHUB_REPOSITORY"] + "/" + path], timeout=20))


def verified(event, workflow):
    sha = os.environ["GITHUB_SHA"]
    if event == "schedule":
        # A skipped nightly is a success for the same SHA too. Never reuse a PR's
        # narrower checks as evidence that the full suite ran.
        runs = api(f"actions/workflows/{workflow}/runs?event=schedule&status=success&per_page=1")["workflow_runs"]
        return bool(runs and runs[0]["head_sha"] == sha)
    if event != "push":
        return False
    with open(os.environ["GITHUB_EVENT_PATH"]) as stream:
        before = json.load(stream)["before"]
    tree = subprocess.check_output(["git", "rev-parse", "HEAD^{tree}"], text=True).strip()
    for pr in api(f"commits/{sha}/pulls"):
        if not (pr["merged_at"] and pr["merge_commit_sha"] == sha
                and pr["base"]["ref"] == "main" and pr["base"]["sha"] == before
                and pr["head"]["repo"] and pr["head"]["repo"]["full_name"] == os.environ["GITHUB_REPOSITORY"]):
            continue
        head = pr["head"]["sha"]
        if api(f"git/commits/{head}")["tree"]["sha"] != tree:
            continue
        runs = api(f"actions/workflows/{workflow}/runs?event=pull_request&head_sha={head}")["workflow_runs"]
        if runs and runs[0]["head_sha"] == head and runs[0]["conclusion"] == "success":
            return True
    return False


if __name__ == "__main__":
    try:
        skip = verified(os.environ["GITHUB_EVENT_NAME"], sys.argv[1])
    except (OSError, subprocess.SubprocessError, KeyError, ValueError, TypeError) as error:
        print(f"Could not confirm prior checks ({error}), running everything", file=sys.stderr)
        skip = False
    print(str(skip).lower())
