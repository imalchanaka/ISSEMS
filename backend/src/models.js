import mongoose from 'mongoose';

const {Schema, model} = mongoose;
const id = (ref, required = true) => ({type: Schema.Types.ObjectId, ref, required});
const text = {type: String, default: ''};
const date = {type: Date, default: Date.now};
const stars = {type: Number, min: 1, max: 5, validate: Number.isInteger, required: true};
const taskHold = new Schema({reason:{type:String,required:true},at:{type:Date,required:true}},{_id:false});
const upload = new Schema({name: String, mime: String, bytes: Buffer}, {_id: true});
const make = (name, collection, fields, indexes = []) => {
  const schema = new Schema(fields, {timestamps: true, collection, strict: 'throw'});
  for (const [keys, options] of indexes) schema.index(keys, options);
  return model(name, schema);
};
export const Branch = make('Branch', 'branches', {
  name: {type: String, required: true}, code: {type: String, unique: true, required: true},
  address: text, contact: text, opening: String, closing: String, grace: Number,
  days: [Number], active: {type: Boolean, default: true}
});
export const User = make('User', 'users', {
  employeeCode: {type: String, unique: true, required: true}, name: String,
  email: {type: String, unique: true, required: true}, contact: text,
  branch: id('Branch', false), designation: text,
  // Preserve legacy references without loading or editing them.
  department: {type: Schema.Types.ObjectId, select: false, immutable: true},
  picture: upload, passwordHash: {type: String, required: true, select: false},
  role: {type: String, enum: ['employee','manager','admin'], required: true},
  status: {type: String, enum: ['pending','active','rejected','suspended','inactive','deleted'], default: 'pending'},
  language: {type: String, enum: ['en','si','ta'], default: 'en'}
}, [[{branch: 1, role: 1}, {}]]);
export const Attendance = make('Attendance', 'attendance', {
  employee: id('User'), branch: id('Branch'), day: String, inAt: Date, outAt: Date,
  originalInAt: Date, originalOutAt: Date, minutes: Number, punctuality: String,
  classification: String, review: {type: String, default: 'Pending Approval'},
  reviewer: id('User', false), reviewedAt: Date, feedback: text, confirmedPunctuality: text
}, [[{employee: 1, day: 1}, {unique: true}], [{branch: 1, day: -1}, {}]]);
export const Reason = make('Reason', 'attendanceReasons', {
  attendance: id('Attendance'), employee: id('User'), branch: id('Branch'), day: String,
  category: String, explanation: String, files: [upload], review: {type: String, default: 'Pending Approval'}, feedback: text
}, [[{attendance: 1}, {unique: true}]]);
export const Official = make('Official', 'assignedTasks', {
  title: String, description: String, instructions: text, start: String, due: String,
  priority: String, author: id('User'), branch: id('Branch'), cancelled: {type: Boolean, default: false}
}, [[{due: 1}, {}]]);
export const Assignment = make('Assignment', 'taskAssignments', {
  task: id('Official'), employee: id('User'), branch: id('Branch'), state: {type: String, default: 'Pending'}, holdHistory:[taskHold]
}, [[{task: 1, employee: 1}, {unique: true}], [{branch: 1, state: 1}, {}]]);
export const Personal = make('Personal', 'personalTasks', {
  employee: id('User'), branch: id('Branch'), title: String, description: String,
  day: String, start: text, end: text, priority: String, notes: text,
  state: {type: String, default: 'Pending'}, holdHistory:[taskHold]
}, [[{branch: 1, day: -1}, {}]]);
export const Submission = make('Submission', 'taskSubmissions', {
  task: Schema.Types.ObjectId, type: {type: String, enum: ['official','personal']},
  assignment: id('Assignment', false), owner: Schema.Types.ObjectId, employee: id('User'),
  branch: id('Branch'), notes: String, comments: text, files: [upload], version: Number,
  review: {type: String, default: 'Pending Manager Review'}, reviewer: id('User', false),
  reviewedAt: Date, feedback: text
}, [[{owner: 1, type: 1, version: 1}, {unique: true}], [{branch: 1, review: 1}, {}]]);
export const Rating = make('Rating', 'taskRatings', {
  employee: id('User'), reviewer: id('User'), branch: id('Branch'), task: Schema.Types.ObjectId,
  type: String, submission: id('Submission'), overall: stars, quality: stars, completion: stars,
  time: stars, accuracy: stars, productivity: stars, feedback: text, ratedAt: date
}, [[{submission: 1}, {unique: true}], [{employee: 1, ratedAt: -1}, {}]]);
export const Evaluation = make('Evaluation', 'performanceRatings', {
  employee: id('User'), reviewer: id('User'), branch: id('Branch'), from: String, through: String,
  punctuality: stars, attendance: stars, productivity: stars, quality: stars, completion: stars,
  behavior: stars, feedback: text
}, [[{employee: 1, from: 1, through: 1}, {unique: true}], [{branch: 1, createdAt: -1}, {}]]);
export const Notice = make('Notice', 'notifications', {
  user: id('User'), key: String, detail: text, read: {type: Boolean, default: false}
}, [[{user: 1, createdAt: -1}, {}]]);
export const Audit = make('Audit', 'auditLogs', {
  actor: id('User'), action: String, target: Schema.Types.ObjectId, detail: Schema.Types.Mixed
}, [[{target: 1, createdAt: -1}, {}]]);
export const Reset = make('Reset', 'passwordResetTokens', {
  user: id('User'), digest: {type: String, unique: true}, expiresAt: {type: Date, expires: 0}
});
export const Session = make('Session', 'sessions', {
  user: id('User'), expiresAt: {type: Date, expires: 0}
});
export const Setting = make('Setting', 'systemSettings', {key: {type: String, unique: true}, value: Schema.Types.Mixed});
export const Complaint = make('Complaint','complaints',{
  branch:id('Branch'), author:id('User'), title:String, description:String,
  employee:id('User',false), status:{type:String,default:'New'}, response:text
}, [[{branch:1,createdAt:-1},{}]]);
export const publicUser = '_id employeeCode name email contact role status branch designation language';
export const connect = async uri => {
  await mongoose.connect(uri, {serverSelectionTimeoutMS: 8000});
  await Promise.all(Object.values(mongoose.models).map(entry => entry.init()));
};
