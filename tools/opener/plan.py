"""Что в студии происходит в каждом кадре. plan.py plan.json"""
import json, sys
from timing import CUT, FPS, LOOK, N
ease = lambda x: (lambda x: x*x*(3-2*x))(min(1, max(0, x)))
json.dump([dict(ident=.55+k/FPS*1.45 if k < CUT else None, t=k/FPS,
    look=[round(-7*(1-ease((k-LOOK)/5)), 2), round(1.5*(1-ease((k-LOOK)/5)), 2)],  # косится на доску, потом замечает камеру
    blink=any(b <= k < b+3 for b in (46, LOOK-2)), tw=(k//25) % 2 == 0) for k in range(N)], open(sys.argv[1], "w"))
