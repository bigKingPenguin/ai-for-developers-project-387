import "@typespec/http";
import "@typespec/openapi";

using TypeSpec.Http;
using TypeSpec.OpenAPI;

@service(#{ title: "By Appointment Only" })
namespace Booking;

alias DurationMinutes = 15 | 30 | 60;

model MeetingType {
  @minLength(1) id: string;
  title: string;
  description: string;
  durationMinutes: DurationMinutes;
}

model MeetingTypeInput {
  /** Trim leading and trailing Unicode whitespace, then require a single line of 1–100 Unicode code points. */
  title: MeetingType.title;
  /** Trim leading and trailing Unicode whitespace, then require 1–500 Unicode code points. Preserve internal spaces and line breaks. */
  description: MeetingType.description;
  // Keep the original JSON number until the integer check, without float rounding.
  @extension("x-go-type", "json.Number")
  durationMinutes: DurationMinutes;
  ...Record<never>;
}

alias CommonCode = "required" | "invalid_type";
alias SingleLineCode = CommonCode | "too_long" | "must_be_single_line";
alias PurposeCode = "invalid_type" | "too_long";
alias DateCode = CommonCode | "invalid_date" | "non_working_day";
alias StartCode = CommonCode | "invalid_time" | "invalid_start";

alias FieldName = "title" | "description" | "durationMinutes" | "meetingTypeId" | "date" | "start" | "topic" | "purpose" | "guestName" | "guestEmail";
alias FieldCode = SingleLineCode | PurposeCode | DateCode | StartCode | "unsupported_duration" | "invalid_email";

model FieldError {
  field: FieldName;
  code: FieldCode;
}

model FieldReason<Field extends FieldName, Code extends FieldCode> extends FieldError {
  field: Field;
  code: Code;
}

// Both unions use the same two JSON keys. Keep the Go handler's flat enum
// representation while OpenAPI and the SDK narrow the permitted pairs.
@extension("x-go-type", "FieldError")
union MeetingTypeFieldError {
  FieldReason<"title", SingleLineCode>,
  FieldReason<"description", CommonCode | "too_long">,
  FieldReason<"durationMinutes", CommonCode | "unsupported_duration">,
}

@extension("x-go-type", "FieldError")
union AppointmentFieldError {
  FieldReason<"meetingTypeId", CommonCode>,
  FieldReason<"date", DateCode>,
  FieldReason<"start", StartCode>,
  FieldReason<"topic", SingleLineCode>,
  FieldReason<"purpose", PurposeCode>,
  FieldReason<"guestName", SingleLineCode>,
  FieldReason<"guestEmail", CommonCode | "invalid_email">,
}

enum ValidationFailureCode { validation_failed }

model ValidationFailure<Error> {
  code: ValidationFailureCode;
  @minItems(1) fields: Error[];
}

model Failure<Status extends int32, Body> {
  @statusCode status: Status;
  @body body: Body;
}

model CodeOnly<Code> {
  code: Code;
  ...Record<never>;
}

model InvalidRequestBody is CodeOnly<"invalid_request">;
model RequestBodyTooLargeBody is CodeOnly<"request_body_too_large">;
model UnsupportedMediaTypeBody is CodeOnly<"unsupported_media_type">;
model InternalErrorBody is CodeOnly<"internal_error">;
model ServiceUnavailableBody is CodeOnly<"service_unavailable">;
model DuplicateMeetingTypeBody is CodeOnly<"duplicate_meeting_type">;
model SlotUnavailableBody is CodeOnly<"slot_unavailable">;
alias TechnicalFailure = Failure<500, InternalErrorBody> | Failure<503, ServiceUnavailableBody>;
alias PostRequestFailure<Error> = Failure<400, InvalidRequestBody> | Failure<413, RequestBodyTooLargeBody>
  | Failure<415, UnsupportedMediaTypeBody> | Failure<422, ValidationFailure<Error>>;

@route("/api/meeting-types")
@post
@operationId("createMeetingType")
op createMeetingType(@body body: MeetingTypeInput): {
  @statusCode status: 201;
  @body body: MeetingType;
} | PostRequestFailure<MeetingTypeFieldError> | Failure<409, DuplicateMeetingTypeBody>
  | TechnicalFailure;

@route("/api/meeting-types")
@get
@operationId("listMeetingTypes")
op listMeetingTypes(): MeetingType[] | TechnicalFailure;

@pattern("^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")
scalar MoscowTime extends string;

model Slot {
  start: MoscowTime;
  end: MoscowTime;
}

model AvailabilityDay {
  date: plainDate;
  slots: Slot[];
}

model Availability {
  @minItems(14) @maxItems(14) days: AvailabilityDay[];
}

@route("/api/meeting-types/{meetingTypeId}/availability")
@get
@operationId("getMeetingTypeAvailability")
op getMeetingTypeAvailability(@path @minLength(1) meetingTypeId: string): Availability
  | Failure<404, MeetingTypeNotFoundBody> | TechnicalFailure;

model MeetingTypeNotFoundBody is CodeOnly<"meeting_type_not_found">;

model CreateAppointmentInput {
  meetingTypeId: string;
  // Keep the text for calendar validation even if a decoder skips format checks.
  @extension("x-go-type", "string") date: plainDate;
  start: MoscowTime;
  /** Trim leading and trailing Unicode whitespace, then require a single line of 1–100 Unicode code points. */
  topic: string;
  /** Trim leading and trailing Unicode whitespace, then require at most 250 Unicode code points. Preserve internal spaces and line breaks. Empty or whitespace-only purpose is omitted. */
  purpose?: string;
  /** Trim leading and trailing Unicode whitespace, then require a single line of 1–100 Unicode code points. */
  guestName: string;
  /** Trim leading and trailing Unicode whitespace, then require one syntactically valid email address. */
  guestEmail: string;
  ...Record<never>;
}

model Appointment {
  @minLength(1) id: string;
  meetingType: MeetingType;
  date: plainDate;
  start: MoscowTime;
  end: MoscowTime;
  topic: string;
  /** Preserved only when the guest provided a purpose. */
  purpose?: string;
  guestName: string;
  guestEmail: string;
}

@route("/api/appointments")
@post
@operationId("createAppointment")
op createAppointment(@body body: CreateAppointmentInput): {
  @statusCode status: 201;
  @body body: Appointment;
} | PostRequestFailure<AppointmentFieldError> | Failure<404, MeetingTypeNotFoundBody>
  | Failure<409, SlotUnavailableBody> | TechnicalFailure;

model UpcomingAppointment {
  ...Appointment;
  isCurrent: boolean;
}

@route("/api/appointments/upcoming")
@get
@operationId("listUpcomingAppointments")
op listUpcomingAppointments(): UpcomingAppointment[] | TechnicalFailure;
