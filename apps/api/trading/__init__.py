from fastapi import APIRouter, HTTPException

from .desk import Command, Desk
from .venue import Block

__all__ = ["Desk", "router"]


def router(desk):
    api = APIRouter(prefix="/api/trading")

    @api.get("")
    def status():
        return desk.view()

    @api.get("/paper-reports")
    def reports():
        return list(desk.store.paper_reports())

    @api.post("")
    def execute(c: Command):
        try:
            desk.run(c)
            return desk.view()
        except Block as e:
            raise HTTPException(409, str(e)) from None

    return api
