import {defineRpc} from '@getpaseo/plugin';
import {z} from 'zod';
export const trackingSchema=z.discriminatedUnion('mode',[
 z.object({mode:z.literal('batch'),targets:z.array(z.string().trim().min(1).max(200)).min(1).max(200),size:z.number().int().min(1).max(20),criterion:z.string().trim().min(1).max(1200)}),
 z.object({mode:z.literal('scheduled'),job:z.string().trim().min(1).max(120),anchor:z.number().int().positive(),intervalMin:z.number().int().min(1).max(10080),graceMin:z.number().int().min(0).max(1440),maxRunMin:z.number().int().min(1).max(1440)})
]);
export const runView=z.object({signature:z.string().optional(),status:z.string(),auditNeeded:z.boolean().optional(),checkedAt:z.number(),detail:z.string(),file:z.string(),verified:z.number().optional(),total:z.number().optional(),next:z.array(z.string()).optional(),artifact:z.string().optional(),runTag:z.string().optional(),latestAt:z.number().optional(),lastSuccessAt:z.number().optional(),added:z.number().optional(),changedAt:z.number().optional(),alertAt:z.number().optional()});
export const trackingRpc=defineRpc({name:'tracking.read',input:z.object({}),output:z.object({views:z.record(z.string(),runView)})});
