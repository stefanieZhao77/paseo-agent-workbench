import {defineRpc} from '@getpaseo/plugin';
import {z} from 'zod';
const workspace=z.object({workspaceId:z.string().min(1).max(180),directory:z.string().min(1).max(3000)});
const issue=z.object({id:z.string(),title:z.string(),status:z.string(),lane:z.enum(['ready','blocked','progress','other']),priority:z.number().nullable()});
const edge=z.object({id:z.string(),title:z.string(),status:z.string(),kind:z.string()});
export const beadsQueue=defineRpc({name:'beads.queue',input:workspace,output:z.object({issues:z.array(issue),truncated:z.boolean()})});
export const beadsDetail=defineRpc({name:'beads.detail',input:workspace.extend({issueId:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$/)}),output:z.object({id:z.string(),title:z.string(),description:z.string(),acceptance:z.string(),dependencies:z.array(edge),dependents:z.array(edge)})});
