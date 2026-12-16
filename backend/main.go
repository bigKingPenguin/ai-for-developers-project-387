package main

import (
	"flag"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/bigKingPenguin/ai-for-developers-project-387/backend/internal/api/generated"
	middleware "github.com/oapi-codegen/nethttp-middleware"
)

func main() {
	defaultAddr := "127.0.0.1:8080"
	if port := os.Getenv("PORT"); port != "" {
		defaultAddr = net.JoinHostPort("0.0.0.0", port)
	}
	addr := flag.String("addr", defaultAddr, "HTTP listen address")
	dir := flag.String("dir", "frontend/dist", "directory containing the built frontend")
	flag.Parse()

	dbPath := os.Getenv("BOOKING_DB")
	if dbPath == "" {
		dbPath = "data/calendar.sqlite"
	}
	db, err := openCalendar(dbPath)
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", *addr)
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	if err := registerAPI(mux, calendarAPI{db: db, now: time.Now}); err != nil {
		log.Fatal(err)
	}
	dist := os.DirFS(*dir)
	serveFile := func(w http.ResponseWriter, r *http.Request, name string) {
		info, err := fs.Stat(dist, name)
		if err != nil || !info.Mode().IsRegular() {
			http.NotFound(w, r)
			return
		}
		http.ServeFileFS(w, r, dist, name)
	}
	servePage := func(w http.ResponseWriter, r *http.Request) {
		serveFile(w, r, "index.html")
	}
	mux.HandleFunc("GET /{$}", servePage)
	mux.HandleFunc("GET /book", servePage)
	mux.HandleFunc("GET /book/{meetingTypeId}", servePage)
	mux.HandleFunc("GET /book/{meetingTypeId}/confirm", servePage)
	mux.Handle("GET /manage", http.RedirectHandler("/manage/formats", http.StatusFound))
	mux.HandleFunc("GET /manage/formats", servePage)
	mux.HandleFunc("GET /manage/upcoming", servePage)
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		serveFile(w, r, strings.TrimPrefix(r.URL.Path, "/"))
	})

	server := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	fmt.Printf("Listening on http://%s\n", listener.Addr())
	log.Fatal(server.Serve(listener))
}

func registerAPI(mux *http.ServeMux, handler calendarAPI) error {
	spec, err := generated.GetSpec()
	if err != nil {
		return err
	}
	validate := middleware.OapiRequestValidatorWithOptions(spec, &middleware.Options{
		ErrorHandlerWithOpts: apiValidationError,
	})
	strict := generated.NewStrictHandlerWithOptions(handler, nil, generated.StrictHTTPServerOptions{
		RequestErrorHandlerFunc:  func(w http.ResponseWriter, _ *http.Request, _ error) { invalidRequest(w) },
		ResponseErrorHandlerFunc: internalError,
	})
	generated.HandlerWithOptions(strict, generated.StdHTTPServerOptions{
		BaseRouter: mux,
		// Последний middleware оборачивает предыдущие: сначала байты, затем схема.
		Middlewares: []generated.MiddlewareFunc{validate, checkPostBody(spec), canonicalRoutePath},
	})
	return nil
}
