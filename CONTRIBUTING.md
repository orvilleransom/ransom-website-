# Contributing

Before changing this repository, read [AGENTS.md](AGENTS.md) in full and any more-specific instructions under the directory you plan to edit. The agent guide is the canonical source for architecture, privacy, testing, deployment and multi-contributor coordination.

For code changes, work from a task branch and open a focused pull request. Include the files you own, behavior changed, tests run and their results, and any deployment or Supabase steps still required.

Vercel is the target host for the static site. Keep the project connected to this repository with `main` as the production branch and use Vercel preview deployments to review pull requests. Do not retire the previous Render service or its configuration until the Vercel production deployment and `ransommccauley.com` have both been verified. Never claim a change is live based only on a merge; check the exact production commit and test the public URL.
