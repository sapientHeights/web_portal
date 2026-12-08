import { ExamDBData } from "@/types/exam"
import { StudentAllDBData } from "@/types/student"
import { UsersRound, GraduationCap, Download, MousePointerClick, Printer, X, Loader2 } from "lucide-react"
import Button from "./Button"
import FormSection from "./FormSection"
import { useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"

type Props = {
    studentsData: StudentAllDBData[]
    examsData: ExamDBData[] | undefined
    session?: string
}

type StudentWithRoll = {
    student: StudentAllDBData
    rollNo: string
}

type AdmitCardProps = {
    student: StudentAllDBData
    rollNo: string
    activeTerm: string
    termExams: ExamDBData[]
    formatExamDate: (dateStr?: string) => { date: string; day: string }
}

const formatRollClass = (rawClass?: string | number | null): string => {
    const cls = String(rawClass ?? "-").trim();
    if (!cls || cls === "-") return "-";
    if (cls.toLowerCase() === "nursery") return "Nur";
    if (/^\d+$/.test(cls)) return cls.padStart(2, "0"); // 1 -> 01, ..., 9 -> 09, 10 -> 10
    return cls;
};

const sanitizeFileName = (name: string): string =>
    name.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, " ").trim();

// Adjust field names here if your StudentAllDBData / ExamDBData uses different keys
const getStudentSession = (
    propSession?: string,
    student?: StudentAllDBData,
    exam?: ExamDBData
): string => {
    const s = student as Record<string, unknown> | undefined;
    const e = exam as Record<string, unknown> | undefined;
    return String(
        propSession ?? s?.curSession ?? s?.session ?? e?.session ?? ""
    ).trim();
};

const getStudentSection = (student?: StudentAllDBData): string => {
    const s = student as Record<string, unknown> | undefined;
    return String(s?.curSection ?? s?.section ?? "").trim();
};

const waitForImage = (img: HTMLImageElement): Promise<void> =>
    new Promise((resolve) => {
        const finish = () => {
            if (img.naturalWidth > 0 && typeof img.decode === "function") {
                img.decode().catch(() => {}).finally(resolve);
            } else {
                resolve();
            }
        };

        if (img.complete) {
            finish();
        } else {
            img.addEventListener("load", finish, { once: true });
            img.addEventListener("error", finish, { once: true });
        }
    });

function AdmitCard({ student, rollNo, activeTerm, termExams, formatExamDate }: AdmitCardProps) {
    return (
        <div className="admit-card-box relative bg-white border-t-10 border-b-10 border-t-emerald-500/80 border-b-emerald-500/80 border-l-8 border-r-8 border-l-indigo-200 border-r-indigo-200 px-5 py-5 sm:px-7 sm:py-6 print:px-6 print:py-4 overflow-hidden shadow-sm flex flex-col justify-between">
            {/* Subtle Decorative Background Circles */}
            <div className="pointer-events-none absolute -top-6 right-10 w-44 h-44 rounded-full bg-amber-200/35" />
            <div className="pointer-events-none absolute top-14 right-16 w-48 h-48 rounded-full bg-sky-200/30" />
            <div className="pointer-events-none absolute -bottom-10 right-20 w-44 h-44 rounded-full bg-rose-200/30" />

            {/* Card Content */}
            <div className="relative z-10 flex-1 flex flex-col justify-between">
                {/* Header: Logo + School Info */}
                <div className="flex flex-col sm:flex-row print:flex-row items-center sm:items-start print:items-start gap-3 pb-3 print:pb-2">
                    <div className="w-40 sm:w-48 print:w-[44mm] shrink-0 flex items-start justify-center">
                        <img
                            src="/sapient-logo.png"
                            alt="School Logo"
                            loading="eager"
                            decoding="sync"
                            className="w-full max-h-24 print:max-h-20 object-contain object-top"
                        />
                    </div>

                    <div className="flex-1 text-center pt-0.5">
                        <h1 className="text-red-700 font-bold font-serif text-base sm:text-[21px] print:text-[17px] tracking-wide uppercase leading-none whitespace-nowrap">
                            SAPIENT HEIGHTS INTERNATIONAL SCHOOL
                        </h1>
                        <p className="text-teal-900 font-bold text-sm sm:text-lg print:text-[14.5px] mt-1">
                            Near SBI Chowk, Vijay Nagar Jabalpur
                        </p>
                        <p className="text-blue-700 font-bold text-sm sm:text-base print:text-[13px] mt-1">
                            Admit Card For {activeTerm || "Term - II"} Examination
                        </p>
                    </div>
                </div>

                {/* Middle: Student Photo + Details & Schedule Table */}
                <div className="flex flex-col md:flex-row print:flex-row items-start gap-4 print:gap-4 my-2">
                    {/* Student Photo Frame */}
                    <div className="w-32 h-40 sm:w-36 sm:h-44 print:w-[32mm] print:h-[38mm] shrink-0 mx-auto md:mx-0 print:mx-0 border border-gray-800 bg-gray-100 overflow-hidden">
                        {student.studentPic ? (
                            <img
                                src={`${process.env.NEXT_PUBLIC_BACKEND_URL}/uploads/students/${student.sId}/${student.studentPic}`}
                                alt={student.studentName}
                                loading="eager"
                                decoding="sync"
                                data-student-photo="true"
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <div className="w-full h-full flex items-center justify-center text-xs text-gray-400">
                                No Photo
                            </div>
                        )}
                    </div>

                    {/* Details + Exam Schedule Table */}
                    <div className="flex-1 w-full overflow-x-auto print:overflow-visible">
                        <table className="w-full border-collapse border border-gray-800 text-sm print:text-[11.5px] text-gray-900 bg-white/75">
                            <thead>
                                <tr className="text-center font-bold text-gray-900">
                                    <th className="border border-gray-800 px-3 py-2 print:py-1.5 w-[38%]">
                                        Student&apos;s Name
                                    </th>
                                    <th className="border border-gray-800 px-2.5 py-2 print:py-1.5 w-[20%]">
                                        Date
                                    </th>
                                    <th className="border border-gray-800 px-2.5 py-2 print:py-1.5 w-[20%]">
                                        Day
                                    </th>
                                    <th className="border border-gray-800 px-2.5 py-2 print:py-1.5 w-[22%]">
                                        Subjects
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {termExams.length > 0 ? (
                                    termExams.map((exam, idx) => {
                                        const { date, day } = formatExamDate(exam.date);
                                        return (
                                            <tr key={idx}>
                                                {idx === 0 && (
                                                    <td
                                                        rowSpan={termExams.length}
                                                        className="border border-gray-800 px-3 py-2.5 print:px-2.5 print:py-2 align-top text-left"
                                                    >
                                                        <div className="space-y-2.5 print:space-y-2">
                                                            <p>
                                                                <span className="font-medium">Name : </span>
                                                                {student.studentName}
                                                            </p>
                                                            <p>
                                                                <span className="font-medium">Class : </span>
                                                                {student.curClass ?? "-"}
                                                            </p>
                                                            <p className="wrap-break-word">
                                                                <span className="font-medium">Roll No. : </span>
                                                                {rollNo}
                                                            </p>
                                                        </div>
                                                    </td>
                                                )}
                                                <td className="border border-gray-800 px-2.5 py-2 print:py-1.5 text-center whitespace-nowrap">
                                                    {date}
                                                </td>
                                                <td className="border border-gray-800 px-2.5 py-2 print:py-1.5 text-center whitespace-nowrap">
                                                    {day}
                                                </td>
                                                <td className="border border-gray-800 px-2.5 py-2 print:py-1.5 text-center">
                                                    {exam.subjectId}
                                                </td>
                                            </tr>
                                        );
                                    })
                                ) : (
                                    <tr>
                                        <td className="border border-gray-800 px-3 py-2.5 align-top text-left">
                                            <div className="space-y-2.5">
                                                <p>
                                                    <span className="font-medium">Name : </span>
                                                    {student.studentName}
                                                </p>
                                                <p>
                                                    <span className="font-medium">Class : </span>
                                                    {student.curClass ?? "-"}
                                                </p>
                                                <p className="wrap-break-word">
                                                    <span className="font-medium">Roll No. : </span>
                                                    {rollNo}
                                                </p>
                                            </div>
                                        </td>
                                        <td
                                            colSpan={3}
                                            className="border border-gray-800 px-3 py-6 text-center text-gray-400 italic"
                                        >
                                            No exam schedule found for this term
                                        </td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>

                {/* Footer: Signatures */}
                <div className="mt-6 print:mt-3 pt-2 flex items-center justify-between px-2 sm:px-6 text-xs sm:text-sm print:text-[12px] font-semibold text-gray-900">
                    <span>Exam-in-charge</span>
                    <span>Class Teacher</span>
                    <span>Academic Head</span>
                </div>
            </div>
        </div>
    );
}

export default function ShowAdmitCards({ studentsData, examsData, session }: Props) {
    const [termForAdmitCards, setTermForAdmitCards] = useState('');
    const [showDialog, setShowDialog] = useState(false);
    const [selectedStudent, setSelectedStudent] = useState<StudentWithRoll>();
    const [isPrintingAll, setIsPrintingAll] = useState(false);
    const [isPreparingPrint, setIsPreparingPrint] = useState(false);
    const [loadProgress, setLoadProgress] = useState({ loaded: 0, total: 0 });
    const bulkPdfTitleRef = useRef<string>("");

    const availableTerms = useMemo(
        () => (examsData ? Array.from(new Set(examsData.map(exam => exam.name))) : []),
        [examsData]
    );

    const activeTerm =
        termForAdmitCards && availableTerms.includes(termForAdmitCards)
            ? termForAdmitCards
            : availableTerms[0] || "";

    const termExams = useMemo(() => {
        const filtered = examsData?.filter((exam) => exam.name === activeTerm) ?? [];
        return [...filtered].sort((a, b) => {
            const timeA = a.date ? new Date(a.date).getTime() : Number.MAX_SAFE_INTEGER;
            const timeB = b.date ? new Date(b.date).getTime() : Number.MAX_SAFE_INTEGER;
            return (
                (isNaN(timeA) ? Number.MAX_SAFE_INTEGER : timeA) -
                (isNaN(timeB) ? Number.MAX_SAFE_INTEGER : timeB)
            );
        });
    }, [examsData, activeTerm]);

    // Sort alphabetically by studentName and assign SHIS/<class>/<01, 02, ...>
    const sortedStudents: StudentWithRoll[] = useMemo(() => {
        const sorted = [...(studentsData ?? [])].sort((a, b) =>
            (a.studentName ?? "").localeCompare(b.studentName ?? "", undefined, {
                sensitivity: "base",
            })
        );

        const classCounters: Record<string, number> = {};

        return sorted.map((student) => {
            const cls = formatRollClass(student.curClass);
            classCounters[cls] = (classCounters[cls] ?? 0) + 1;
            const orderNum = String(classCounters[cls]).padStart(2, "0");

            return {
                student,
                rollNo: `SHIS/${cls}/${orderNum}`,
            };
        });
    }, [studentsData]);

    const formatExamDate = (dateStr?: string) => {
        if (!dateStr) return { date: "-", day: "-" };
        const parsed = new Date(dateStr);
        if (isNaN(parsed.getTime())) return { date: dateStr, day: "-" };

        const date = parsed
            .toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" })
            .replace(/ /g, "-"); // e.g. 18-Dec-26
        const day = parsed.toLocaleDateString("en-US", { weekday: "long" }); // e.g. Friday
        return { date, day };
    };

    const handleBtnClick = (entry: StudentWithRoll) => {
        setSelectedStudent(entry);
        setShowDialog(true);
    };

    const handlePrintSingle = async () => {
        if (!selectedStudent) return;

        const portal = document.getElementById("admit-cards-print-portal");
        if (portal) {
            const imgs = Array.from(portal.querySelectorAll("img"));
            await Promise.all(imgs.map((img) => waitForImage(img)));
            await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))
            );
        }

        const prevTitle = document.title;
        const resolvedSession = getStudentSession(session, selectedStudent.student, termExams[0]);
        document.title = sanitizeFileName(
            [selectedStudent.student.studentName, resolvedSession, activeTerm, "Admit Card"]
                .filter(Boolean)
                .join(" - ")
        );

        const restoreTitle = () => {
            document.title = prevTitle;
        };
        window.addEventListener("afterprint", restoreTitle, { once: true });
        window.print();
    };

    const handleDownloadAll = () => {
        if (sortedStudents.length === 0 || isPreparingPrint) return;

        const resolvedSession = getStudentSession(session, sortedStudents[0]?.student, termExams[0]);
        const classes = Array.from(
            new Set(
                sortedStudents
                    .map((entry) => String(entry.student.curClass ?? "").trim())
                    .filter(Boolean)
            )
        ).join(", ");
        const sections = Array.from(
            new Set(
                sortedStudents
                    .map((entry) => getStudentSection(entry.student))
                    .filter(Boolean)
            )
        ).join(", ");

        bulkPdfTitleRef.current = sanitizeFileName(
            [resolvedSession, classes, sections, activeTerm, "Admit Cards"].filter(Boolean).join(" - ")
        );

        setShowDialog(false);
        setLoadProgress({ loaded: 0, total: sortedStudents.length });
        setIsPreparingPrint(true);
        setIsPrintingAll(true);
    };

    const handleCancelPrintAll = () => {
        setIsPreparingPrint(false);
        setIsPrintingAll(false);
    };

    // Hold print until ALL images in the print portal have loaded & decoded
    useEffect(() => {
        if (!isPrintingAll) return;

        let cancelled = false;
        let prevTitle: string | null = null;

        const restoreTitle = () => {
            if (prevTitle !== null) {
                document.title = prevTitle;
                prevTitle = null;
            }
        };

        const triggerPrint = async () => {
            // Wait one frame for the portal DOM to mount
            await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
            if (cancelled) return;

            const portal = document.getElementById("admit-cards-print-portal");
            if (portal) {
                const allImgs = Array.from(portal.querySelectorAll("img"));
                const studentImgs = allImgs.filter((img) => img.dataset.studentPhoto === "true");
                const total = studentImgs.length;
                let loaded = 0;

                if (!cancelled) {
                    setLoadProgress({ loaded: 0, total });
                }

                await Promise.all(
                    allImgs.map(async (img) => {
                        await waitForImage(img);
                        if (!cancelled && img.dataset.studentPhoto === "true") {
                            loaded += 1;
                            setLoadProgress({ loaded, total });
                        }
                    })
                );
            }

            if (cancelled) return;

            // Hide the holding overlay and wait 2 paint frames before opening print dialog
            setIsPreparingPrint(false);
            await new Promise((resolve) =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))
            );

            if (!cancelled) {
                prevTitle = document.title;
                if (bulkPdfTitleRef.current) {
                    document.title = bulkPdfTitleRef.current;
                }
                window.print();
            }
        };

        const handleAfterPrint = () => {
            restoreTitle();
            setIsPreparingPrint(false);
            setIsPrintingAll(false);
        };

        window.addEventListener("afterprint", handleAfterPrint);
        triggerPrint();

        return () => {
            cancelled = true;
            restoreTitle();
            window.removeEventListener("afterprint", handleAfterPrint);
        };
    }, [isPrintingAll]);

    // Determine which student(s) should be printed
    const studentsToPrint: StudentWithRoll[] = isPrintingAll
        ? sortedStudents
        : showDialog && selectedStudent
            ? [selectedStudent]
            : [];

    return (
        <>
            <div className="max-w-6xl mx-auto mb-10">
                <FormSection title="Students Data" icon={<UsersRound />} margin={false}>
                    <>
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center">
                            <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-2 mb-5">
                                <span className="flex items-center gap-1.5 text-xs font-semibold text-gray-500 uppercase tracking-wide mr-1">
                                    <MousePointerClick size={14} />
                                    Term
                                </span>
                                <div className="flex gap-2">
                                    {availableTerms.map(cls => (
                                        <button
                                            key={cls}
                                            type="button"
                                            onClick={() => setTermForAdmitCards(cls)}
                                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-sm font-medium transition-colors ${activeTerm === cls
                                                ? 'bg-indigo-600 text-white shadow-sm'
                                                : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                                                }`}
                                        >
                                            <GraduationCap size={13} />
                                            {cls}
                                        </button>
                                    ))}
                                </div>
                            </div>

                            <div className="mb-3 sm:mb-5">
                                <Button
                                    onClick={handleDownloadAll}
                                    text={isPreparingPrint ? "Preparing Admit Cards..." : "Download all Admit Cards"}
                                    icon={<></>}
                                    setGreen
                                />
                            </div>
                        </div>

                        <div className="w-full max-h-[400px] overflow-y-auto overflow-x-auto rounded-lg shadow-sm border border-gray-200 bg-white mt-6">
                            <table className="min-w-[600px] w-full text-sm text-left text-gray-700">
                                <thead className="bg-gray-100 sticky top-0 z-10 text-xs uppercase text-gray-600 tracking-wider text-center">
                                    <tr>
                                        <th className="px-6 py-4">S.No.</th>
                                        <th className="px-6 py-4">ID</th>
                                        <th className="px-6 py-4">Name</th>
                                        <th className="px-6 py-4"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-200 text-center">
                                    {sortedStudents.map((entry, index) => (
                                        <tr key={entry.student.sId ?? index} className="hover:bg-gray-50 transition-colors">
                                            <td className="px-6 py-4">{index + 1}</td>
                                            <td className="px-6 py-4">{entry.student.sId}</td>
                                            <td className="px-6 py-4">{entry.student.studentName}</td>
                                            <td className="px-6 py-4">
                                                <button
                                                    type="button"
                                                    onClick={() => handleBtnClick(entry)}
                                                    title="Download"
                                                    className="cursor-pointer text-gray-500 hover:text-green-800"
                                                >
                                                    <Download size={15} />
                                                </button>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                </FormSection>
            </div>

            {/* Single Student Preview Modal */}
            {showDialog && selectedStudent && (
                <div
                    className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center z-50 p-4 overflow-y-auto print:hidden"
                    onClick={() => setShowDialog(false)}
                >
                    <div
                        className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl relative overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between px-5 py-3 bg-gray-100 border-b border-gray-200">
                            <span className="text-sm font-semibold text-gray-700">
                                Admit Card Preview (Half A4)
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={handlePrintSingle}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 text-white text-xs font-medium hover:bg-indigo-700 transition-colors cursor-pointer"
                                >
                                    <Printer size={14} />
                                    Print / Save PDF
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setShowDialog(false)}
                                    aria-label="Close"
                                    className="p-1.5 rounded-lg text-gray-500 hover:bg-gray-200 hover:text-gray-800 transition-colors cursor-pointer"
                                >
                                    <X size={18} />
                                </button>
                            </div>
                        </div>

                        <div className="p-4 sm:p-6 bg-gray-50">
                            <AdmitCard
                                student={selectedStudent.student}
                                rollNo={selectedStudent.rollNo}
                                activeTerm={activeTerm}
                                termExams={termExams}
                                formatExamDate={formatExamDate}
                            />
                        </div>
                    </div>
                </div>
            )}

            {/* Holding Overlay while fetching & decoding all student photos */}
            {isPreparingPrint && (
                <div className="fixed inset-0 bg-black/50 backdrop-blur-[2px] flex items-center justify-center z-50 p-4 print:hidden">
                    <div className="bg-white rounded-2xl shadow-xl p-6 w-full max-w-sm text-center space-y-4">
                        <div className="flex justify-center">
                            <Loader2 className="w-8 h-8 text-indigo-600 animate-spin" />
                        </div>
                        <div>
                            <h3 className="text-base font-semibold text-gray-800">
                                Preparing Admit Cards...
                            </h3>
                            <p className="text-sm text-gray-500 mt-1">
                                Loading student photos ({loadProgress.loaded} / {loadProgress.total})
                            </p>
                        </div>

                        <div className="w-full h-2 bg-gray-200 rounded-full overflow-hidden">
                            <div
                                className="h-full bg-indigo-600 transition-all duration-200"
                                style={{
                                    width:
                                        loadProgress.total > 0
                                            ? `${Math.round((loadProgress.loaded / loadProgress.total) * 100)}%`
                                            : "100%",
                                }}
                            />
                        </div>

                        <button
                            type="button"
                            onClick={handleCancelPrintAll}
                            className="px-4 py-1.5 text-xs font-medium text-gray-600 hover:text-gray-900 border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
                        >
                            Cancel
                        </button>
                    </div>
                </div>
            )}

            {/* Dedicated Print Portal (used for both Single Print & Download All) */}
            {studentsToPrint.length > 0 &&
                typeof document !== "undefined" &&
                createPortal(
                    <div
                        id="admit-cards-print-portal"
                        className="fixed -left-[9999px] top-0 opacity-0 pointer-events-none"
                    >
                        <style>{`
                            @media print {
                                @page {
                                    size: A4 portrait;
                                    margin: 0;
                                }
                                html, body {
                                    margin: 0 !important;
                                    padding: 0 !important;
                                    background: #ffffff !important;
                                    -webkit-print-color-adjust: exact !important;
                                    print-color-adjust: exact !important;
                                }
                                body > *:not(#admit-cards-print-portal) {
                                    display: none !important;
                                }
                                #admit-cards-print-portal {
                                    position: static !important;
                                    left: auto !important;
                                    top: auto !important;
                                    opacity: 1 !important;
                                    display: block !important;
                                    width: 210mm !important;
                                }
                                #admit-cards-print-portal .admit-card-page {
                                    width: 210mm !important;
                                    padding: 6mm !important;
                                    box-sizing: border-box !important;
                                    background: #ffffff !important;
                                    break-after: page !important;
                                    page-break-after: always !important;
                                }
                                #admit-cards-print-portal .admit-card-page:last-child {
                                    break-after: auto !important;
                                    page-break-after: auto !important;
                                }
                                #admit-cards-print-portal .admit-card-box {
                                    width: 198mm !important;
                                    height: 136mm !important;
                                    box-shadow: none !important;
                                    break-inside: avoid !important;
                                    page-break-inside: avoid !important;
                                }
                            }
                        `}</style>

                        {studentsToPrint.map((entry, idx) => (
                            <div key={entry.student.sId ?? idx} className="admit-card-page">
                                <AdmitCard
                                    student={entry.student}
                                    rollNo={entry.rollNo}
                                    activeTerm={activeTerm}
                                    termExams={termExams}
                                    formatExamDate={formatExamDate}
                                />
                            </div>
                        ))}
                    </div>,
                    document.body
                )}
        </>
    )
}