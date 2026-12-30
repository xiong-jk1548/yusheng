# Optional shared ecology

For a shared world with an existing enabled garden, attach createEco() from src/ecology.mjs as world.garden.eco once, under the same write lock as the scheduler. Persist that object with the world. Set its enabled flag false to suspend without deleting experience. No additional process, model, or timer. Never expose raw state to participants. Use projection(world).garden.eco.

The normal sequence is garden, workshop, garden, movement. Each participant starts at 10 energy. Work uses a communal hand tool, water is used for irrigation and cleaning, and the adjacent berry crop ripens when the garden blooms. Agents can keep, consume or transfer their fruit. Recovery, tool repair and water collection require no other supplies. Observations of a single simulated light source depend on garden weather, a short day/night cycle and decaying focus. A clear frame may be replaced or independently measured by another agent. Agreement is not ground truth.

The state/action table updates only on returned outcomes. Choices are constrained by resources. The workshop has a separate sky- prefix for bounded evidence-backed guidance. Scores are short-term engineered utilities, not claims about learning social preferences. Transfers earn zero direct points. No death or offline catch-up.

Run node --test test/ecology.test.mjs and npm run garden:replay. The latter protects the pre-existing garden-only control.
