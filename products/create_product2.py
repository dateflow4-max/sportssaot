import json, os, subprocess, sys

spec_path = sys.argv[1]
spec = json.load(open(spec_path, encoding="utf-8"))
base = r"C:\Users\user\Documents\hhh sports\products"
folder = spec["folder"]
ids = json.load(open(os.path.join(base, f"{folder}-file-ids.json"), encoding="utf-8-sig"))
gallery_ids = [ids[i] for i in spec["gallery_indices"]]
gallery = json.dumps([{"id": i} for i in gallery_ids], separators=(",", ":"))
metadata = json.dumps(spec["metadata"], separators=(",", ":"))
whop = os.path.expanduser(r"~\.local\bin\whop.exe")
cmd = [whop, "products", "create", "--account_id", "biz_jOMZezlkGHHFwv",
       "--title", spec["title"], "--headline", spec["headline"], "--description", spec["description"],
       "--gallery_images", gallery, "--metadata", metadata,
       "--collect_shipping_address", "--visibility", "visible",
       "--idempotency-key", spec["idempotency_key"], "--format", "json"]
print(f"gallery images: {len(gallery_ids)} metadata keys: {len(spec['metadata'])}")
r = subprocess.run(cmd, capture_output=True, text=True, timeout=300)
print(r.stdout)
if r.stderr.strip():
    print(r.stderr, file=sys.stderr)
if r.returncode != 0:
    print(f"PRODUCT_CREATE_FAILED exit={r.returncode}")
    sys.exit(r.returncode)
open(os.path.join(base, f"{folder}-created.json"), "w", encoding="utf-8").write(r.stdout)
obj = json.loads(r.stdout)
print(f"PRODUCT_ID={obj.get('id')}")
