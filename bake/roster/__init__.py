"""The cast: one module per character, each with ID and spec() -> dict(name, fig, tris, tex, motions, and optionally gear (props.Gear),
propTris, bind (a Pose), bindName).  Adding a character is adding a file here."""
import importlib, pkgutil


def specs():
    out = {}
    for m in pkgutil.iter_modules(__path__):
        mod = importlib.import_module(__name__ + '.' + m.name); out[mod.ID] = mod.spec
    return {k: v() for k, v in sorted(out.items())}
