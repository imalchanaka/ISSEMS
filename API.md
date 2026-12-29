# Workforce360 REST API

The local UI proxies `/api` requests through Vite. Write requests accept JSON. Authentication uses an HTTP-only session cookie. List endpoints return `items`, `page`, `size` and `total`.

`GET /account/directory` returns `{branches}` with active branches. Registration and account creation require a branch ID and an employee or manager role. Designation is optional free text (up to 100 characters). Admins can filter `GET /directory/users` by role or branch.

| Prefix | Endpoints | Access |
|---|---|---|
| `/account` | `GET /directory`, `POST /register`, `POST /login`, `POST /forgot-password`, `POST /reset-password` | Public |
| `/account` | `GET/PATCH /me`, `GET /me/picture`, `POST /me/password`, `POST /logout` | Signed in |
| `/directory` | `GET /users` | Admin or manager for their branch |
| `/directory` | `POST /users`, `PATCH /users/:id`, `GET/POST /branches`, `PUT /branches/:id` | Admin |
| `/attendance` | `GET /`, `GET /:id/reason/:file` | Role and record scope |
| `/attendance` | `POST /check-in`, `POST /check-out`, `PUT /:id/reason` | Employee |
| `/attendance` | `POST /absence` | Employee or branch manager |
| `/attendance` | `PATCH /:id/review`, `PATCH /:id/reason` | Branch manager |
| `/attendance` | `PATCH /:id/correction`, `GET /events` | Admin. Corrections require a reason. Events stream record changes for immediate refresh. |
| `/work` | `GET /assignments`, `GET /personal`, `GET /submissions`, `GET /submissions/:id/files/:file`, `GET /ratings`, `GET /evaluations` | Role and record scope |
| `/work` | `GET/POST /official`, `PATCH /official/:id`, `POST /official/:id/cancel` | Admin |
| `/work` | `POST /personal`, `PATCH/DELETE /personal/:id`, `PATCH /:type/:id/progress`, `POST /:type/:id/submit` | Assigned employee |
| `/work` | `PATCH /submissions/:id/review`, `POST /evaluations` | Branch manager |
| `/insights` | `GET /overview`, `GET /notifications`, `PATCH /notifications/:id` | Signed in |
| `/insights` | `GET /reports`, `GET /audit` | Admin |
| `/insights` | `GET /complaints`, `POST /complaints`, `PATCH /complaints/:id` | Managers submit and view their own complaints. Administrators review and respond. |

`:type` is `official` or `personal`. For official submissions, the route ID is the individual assignment ID. Dates are `YYYY-MM-DD`. Optional attachments are arrays of objects with `name`, `mime` and `base64`. Attachments are limited to two 2 MB files per submission.

Task progress to In Progress or Ready to Submit, and task submission, require an attendance check-in on the current Asia/Colombo business day; otherwise the API returns 409. To hold an In Progress task, PATCH /work/:type/:id/progress with {"state":"Pending","reason":"..."} (nonblank, up to 1200 characters). Holds record a reason and timestamp in holdHistory; the employee may restart after checking in. Creating or viewing tasks does not require check-in.

## Manual pilot

1. Register one employee and one manager. Check that their dashboards remain unavailable until the administrator approves the accounts.
2. Check in as the employee. From Admin, confirm the record is visible before the manager reviews it. Attempt a duplicate check-in. Check out and verify working time. Report a past absence with the reason blank.
3. Review as the assigned manager. Confirm another branch cannot open the record. Reject a record with feedback and confirm the employee receives the decision.
4. Assign an official task to two employees. Have one submit their work and request a revision. Resubmit and approve with ratings. Confirm that the other employee's status is independent and that both versions remain visible.
5. Create a personal task, submit it for review, and create a separate performance evaluation as the manager.
6. Filter attendance by date range and branch. Export CSV, Excel and PDF. In Sinhala mode, verify the report headings and an entered Sinhala note in the output.
7. Verify login, attendance, and completed work on desktop and narrow mobile widths. Check the language choice after signing out and back in.
