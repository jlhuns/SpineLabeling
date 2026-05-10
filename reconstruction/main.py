from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from api.reconstruct import router as reconstruct_router

app = FastAPI(title="SpineLabeling Reconstruction Service", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(reconstruct_router, prefix="/api")


@app.get("/health")
def health():
    return {"status": "ok"}
