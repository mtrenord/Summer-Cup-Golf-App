# GolfCourseAPI courses

## Find or request a tee

Choose **Request a course** from the sign-in page or **Rounds**. Search for a club or course, then select **View tees**. Results show the location and the number of tees for each rating group. Expand **Hole data** on a tee to see par, stroke index, metres and original yards. Select **Request this tee** to send it to the club’s review queue. A club account is optional. Repeating a pending request displays its existing status. An imported tee is marked **Already in Summer Cup**.

**Find courses near me** appears when the configured GolfCourseAPI account supports proximity search. It asks for the device’s location on demand and looks up courses within 25 km. Name search remains available if the device or the provider cannot return nearby results.

## Review, import or update a course

1. Open **Admin → Course requests** to review a pending tee. Review the ratings, warnings and hole data, then approve or decline. Choose **Link to an existing manual course** to reuse its Summer Cup ID and settings. An exact provider tee match is already linked. **Search and import courses** lets an administrator import a tee without a request.
2. Check the current, API and proposed values by hole. Fix missing pars or stroke indexes and resolve repeated indexes before saving. Nine-hole tees can be requested and previewed. The scorer requires an 18-hole tee.
3. From **Admin → Edit a course**, open a manual course to link it to an API tee, or choose **Refresh from GolfCourseAPI** on a linked course. The proposed values retain fields that differ from the previous provider baseline. **Use API values** fills the form from the current provider data for review. The preview always retains manually maintained green coordinates. Saving keeps the course ID, default selection and existing round snapshots.

The app groups playable tee records by provider course in the round picker. Shared metadata lives in `golf_course_catalog` under the provider’s opaque course ID. A Summer Cup course record supplies the playable tee and its local overrides. GolfCourseAPI groups are `male` and `female`. Each tee retains its name, hole count, totals and available course, slope and bogey ratings for the full course and each nine. The provider’s `handicap` field supplies the hole stroke index. Use `meters` when present. Otherwise multiply `yardage` by 0.9144 and round to a whole metre. Keep provider yardage even when an administrator enters a local distance.

## Edit the provider’s catalogue

When the subscription supports writes, the course editor shows **Create in GolfCourseAPI** for a manual course or **Update in GolfCourseAPI** for a linked course. Review the JSON prepared from the course and change only the intended provider fields. The confirmation screen shows the exact request. If an update includes `tees`, the provider replaces the entire tee set. Compare the current provider data before confirming. A conflict fetches the latest record for comparison and generates a fresh confirmation.

A provider write is independent of a Summer Cup refresh. Use the saved provider course ID to locate and link an upstream creation. Review and refresh a linked course to bring provider changes into Summer Cup.

## Configure, verify and troubleshoot

- Set the `GOLF_COURSE_API_KEY` secret in the existing Site’s runtime environment and deploy a saved version. The Worker sends `Authorization: Bearer <GOLF_COURSE_API_KEY>` only to `https://api.golfcourseapi.com`. A known public location checks entitlement without asking for the visitor’s location. A provider `403` leaves name search available. A provider `401` indicates the configured credential was rejected.
- The Worker uses `GET /v1/search`, `GET /v1/courses/{id}` and, where allowed, `GET /v1/proximity`. Only a confirmed administrator write can send `POST /v1/courses` or `PATCH /v1/courses/{id}`. Searches are cached for ten minutes. Course details are cached for 15 minutes and linked refresh bypasses that cache. D1 enforces per-visitor and upstream request limits.
- Run `npm test` for provider and database regression checks. For a production smoke test, search publicly and view a real tee, then review the admin controls with a club account. The test suite mocks provider writes and conflicts.

[Provider API documentation](https://api.golfcourseapi.com/docs/api/) · [Server integration](../golf-courses.mjs) · [Browser dialogs](../course-tools.js) · [D1 migration](../drizzle/0006_golf_course_api.sql)
