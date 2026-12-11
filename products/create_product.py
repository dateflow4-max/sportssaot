import json, os, subprocess, sys

folder = sys.argv[1]
title, headline, description, metadata, idem = sys.argv[2:7]
base = r"C:\Users\user\Documents\hhh sports\products"
ids = json.load(open(os.path.join(base, f"{folder}-file-ids.json"), encoding="utf-8-sig"))
gallery = json.dumps([{"id": i} for i in ids], separators=(",", ":"))
whop = os.path.expanduser(r"~\.local\bin\whop.exe")
cmd = [whop, "products", "create", "--account_id", "biz_jOMZezlkGHHFwv",
       "--title", title, "--headline", headline, "--description", description,
       "--gallery_images", gallery, "--metadata", metadata,
       "--collect_shipping_address", "--visibility", "visible",
       "--idempotency-key", idem, "--format", "json"]
print(f"gallery images: {len(ids)}")
r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
print(r.stdout)
print(r.stderr, file=sys.stderr)
if r.returncode != 0:
    print(f"PRODUCT_CREATE_FAILED exit={r.returncode}")
    sys.exit(r.returncode)
open(os.path.join(base, f"{folder}-created.json"), "w", encoding="utf-8").write(r.stdout)
obj = json.loads(r.stdout)
print(f"PRODUCT_ID={obj.get('id')}")
