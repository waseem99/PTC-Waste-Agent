"""Human-only authenticated library administration; not in Copilot tool catalog."""
from typing import Literal
from fastapi import Depends
from pydantic import BaseModel,Field,ConfigDict
from backend.intelligence.cases import Principal
from backend.agents import imports

class Draft(BaseModel):
    model_config=ConfigDict(extra="forbid")
    command_key:str=Field(min_length=1,max_length=128)
    payload:dict

class Review(BaseModel):
    model_config=ConfigDict(extra="forbid")
    decision:Literal["approve","reject"]
    path_ids:list[str]=Field(max_length=128)
    note:str=Field(min_length=1,max_length=2000)

class Withdraw(BaseModel):
    model_config=ConfigDict(extra="forbid")
    note:str=Field(min_length=1,max_length=2000)

def register(api,engine,identity,invoke):
    @api.post("/library/{equipment_id}/imports")
    def import_draft(equipment_id:str,body:Draft,principal:Principal=Depends(identity)):
        return {"id":invoke(imports.import_draft,engine,principal,equipment_id,body.command_key,body.payload)}
    @api.get("/library/{equipment_id}/imports/{import_id}")
    def inspect(equipment_id:str,import_id:str,principal:Principal=Depends(identity)):
        return invoke(imports.inspect,engine,principal,equipment_id,import_id)
    @api.post("/library/{equipment_id}/imports/{import_id}/review")
    def review(equipment_id:str,import_id:str,body:Review,principal:Principal=Depends(identity)):
        return {"status":invoke(imports.review,engine,principal,equipment_id,import_id,body.decision,body.path_ids,body.note)}
    @api.post("/library/{equipment_id}/imports/{import_id}/publish")
    def publish(equipment_id:str,import_id:str,principal:Principal=Depends(identity)):
        return {"status":invoke(imports.publish,engine,principal,equipment_id,import_id)}
    @api.post("/library/{equipment_id}/imports/{import_id}/withdraw")
    def withdraw(equipment_id:str,import_id:str,body:Withdraw,principal:Principal=Depends(identity)):
        return {"status":invoke(imports.withdraw,engine,principal,equipment_id,import_id,body.note)}
