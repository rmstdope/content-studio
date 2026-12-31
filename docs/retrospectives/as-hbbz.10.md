# as-hbbz.10

## The arm poses passed validation and failed on real meshes

**What happened.** Verification failed: on both real humanoid meshes, four of the eight poses did
not show what they are called.

**Why.** `blender/pose_views.py` turned the arm bones by fixed angles, right only for arms held
straight out. The build's validation ran Blender on a synthetic figure, and the unit tests stand in
for Blender, so no check saw a mesh whose arms stand another way.

**Cost.** A merged build, a verification round and a second pull request (#1091).

**Prevent by.** A plan whose validation renders a generated shape names the range the real input
takes (here the arm angle: hanging, in an A, straight out) and renders one figure at each end of it,
under _Validation_. `.claude/skills/produce-bead`, _The plan_, item 7.

**Seen before.** Not found.
