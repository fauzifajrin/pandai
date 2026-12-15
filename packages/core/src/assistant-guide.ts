/** Panduan Pandai: how to use the app, for the AI assistant and the Help page. */
export const appGuide = `# Panduan Pandai

## Tentang Pandai

Pandai adalah aplikasi untuk usaha fabrikasi baja, stainless dan bengkel las. Semua pekerjaan ada di satu tempat: dari orang tanya harga, hitung HPP, kirim penawaran, jalankan proyek, kirim barang, serah terima, tagih invoice, sampai catat kas, pembelian, stok dan alat.

Alur kerja yang paling umum:
1. Catat calon pelanggan di [Leads](/leads).
2. Hitung biaya di [Estimasi HPP](/estimasi), lalu buat penawaran.
3. Kirim [Penawaran](/penawaran) ke pelanggan lewat link, WhatsApp atau email.
4. Setelah disetujui, jadikan [Proyek](/proyek) dan atur termin pembayarannya.
5. Mandor lapor progress dari menu [Lapangan](/lapangan).
6. Kirim barang dengan surat jalan, serahkan pekerjaan dengan BAST.
7. Tagih [Invoice](/invoice) per termin dan catat pembayarannya. Kwitansi terbit otomatis.
8. Semua uang masuk dan keluar tercatat di [Kas & biaya](/kas).

Hal dasar yang perlu kamu tahu:
- Menu ada di sisi kiri (di HP, di baris atas yang bisa digeser). Menu yang muncul tergantung peranmu.
- Kotak nama usaha di atas menu menunjukkan usaha yang sedang dibuka. Klik untuk pindah usaha, atau pilih **Tambah usaha**. Satu akun bisa dipakai untuk beberapa usaha.
- Ikon lonceng di kanan atas berisi **Notifikasi**, misalnya pelanggan menyetujui penawaran, invoice lewat jatuh tempo, ada kendala dari lapangan, atau alat sudah waktunya servis. Klik notifikasi untuk membuka halamannya.
- Klik namamu di kanan atas untuk membuka [Akun saya](/akun). Tombol keluar ada di sebelahnya.
- Hampir semua daftar punya filter: kotak cari, periode (per bulan, kuartal, tahun atau rentang tanggal), dan **Urutkan**. Filter tetap ada saat kamu membuka satu baris lalu kembali. Klik **Hapus filter** untuk mengosongkan semuanya.
- Banyak daftar punya tombol **Export Excel**, dan dokumen punya tombol **PDF** untuk dicetak. Nomor dokumen dibuat otomatis saat disimpan.

Usaha baru dipandu lewat halaman [Siapkan usahamu](/mulai): enam langkah, sekitar 15 menit (**Daftar akun**, **Profil usaha**, **Logo & rekening**, **Katalog & template HPP**, **Penawaran pertama**, **Undang tim**). Lanjutkan kapan saja dari dashboard lewat **Lanjutkan setup**.

## Dashboard (/dashboard)

Halaman pertama setelah masuk: ringkasan usaha hari ini. Isinya menyesuaikan peranmu.

Isi dashboard:
- Kotak angka **Kas hari ini**, **Total piutang**, **Jatuh tempo minggu ini** dan **Proyek aktif**. Klik kotaknya untuk membuka detailnya.
- **Siapkan usahamu**: langkah setup yang belum selesai, hanya untuk Pemilik dan Admin.
- **Kinerja**: pilih **Periode** 6 bulan atau 12 bulan. Isinya **Arus kas** (tanpa transfer antar akun), **Pengeluaran terbesar** per kategori, dan **Penawaran** dengan **Tingkat menang**.
- **Perlu perhatian**: **Piutang** yang perlu ditagih, penawaran yang **Menunggu jawaban customer**, **Proyek berjalan**, **Follow-up lead** yang jadwalnya sudah tiba, dan **Stok menipis**.
- **Laba per proyek**: nilai kontrak sebelum PPN dikurangi biaya yang dicatat ke proyek di kas. Pilih **Aktif** atau **Semua**. Kolom **HPP rencana** dan **Margin rencana** hanya terlihat oleh peran yang boleh melihat HPP. Fitur ini ada di paket Pro dan Bisnis.

Tips: supaya tingkat menang akurat, tandai penawaran yang tidak jadi sebagai **Ditolak**.

## Leads (/leads)

Tempat mencatat calon proyek dari WhatsApp, telepon, referensi atau website. Catat sejak pertama kali orang tanya harga, lalu ikuti sampai jadi penawaran, supaya tidak ada yang lupa di-follow-up.

### Menambah lead
1. Buka [Leads](/leads), klik **Tambah lead**.
2. Isi **Nama**, **Perusahaan** (kosongkan kalau perorangan), **No. WhatsApp / telepon**, dan **Email**.
3. Isi **Kebutuhan** (mis. railing SUS 304), **Ukuran / jumlah**, **Lokasi proyek**, dan **Perkiraan nilai (Rp)** kalau ada.
4. Pilih **Sumber**, **Penanggung jawab**, dan tanggal **Follow-up berikutnya**.
5. Klik **Simpan lead**.

Permintaan dari form penawaran di website perusahaanmu masuk otomatis sebagai lead dengan sumber Website, dan kamu dapat notifikasi.

### Mengikuti lead
1. Buka lead dari daftar. Di bagian atas ada garis tahap: **Baru**, **Dihubungi**, **Survey**, **Penawaran**, **Menang**. Klik tahapnya untuk memindahkan lead, lalu konfirmasi.
2. Klik **Chat WhatsApp** untuk langsung menghubungi orangnya.
3. Di kartu **Riwayat follow-up**, tulis apa yang sudah dilakukan (mis. sudah telepon, minta survey Kamis). Isi tanggal **Follow-up lagi** kalau perlu dihubungi lagi, lalu klik **Simpan**.
4. Simpan foto lokasi atau gambar kerja di kartu **Foto & gambar kerja**. Klik **Ubah** untuk memperbaiki data lead.

### Lead tidak jadi
1. Klik **Tandai kalah**.
2. Tulis alasannya (mis. harga, waktu, pilih vendor lain). Alasan wajib diisi supaya bisa dievaluasi nanti.
3. Lead yang kalah bisa dibuka lagi lewat **Buka lagi**.

### Dari lead ke penawaran
Klik **Buat penawaran** di halaman lead. Kalau lead belum terhubung ke pelanggan, data pelanggannya dibuat otomatis dari nama dan kontak lead. Setelah penawaran disimpan, lead pindah ke tahap **Penawaran**. Saat penawaran itu disetujui, lead otomatis jadi **Menang**. Kalau penawarannya sudah ada, tombolnya jadi **Lihat penawaran**.

### Arti tahap lead
- **Baru**: belum dihubungi.
- **Dihubungi**: sudah ngobrol, kebutuhan dicatat.
- **Survey**: jadwal ukur di lokasi.
- **Penawaran**: penawaran sudah dibuat.
- **Menang**: penawaran disetujui.
- **Kalah**: tidak jadi.

Daftar lead punya tab **Aktif**, **Selesai** (Menang dan Kalah) dan **Semua**. Di atas daftar ada **Nilai pipeline aktif**, yaitu jumlah perkiraan nilai lead yang masih berjalan.

## Estimasi HPP (/estimasi)

Untuk menghitung biaya material, upah dan overhead sebelum kasih harga ke customer. Ada empat tab: **Estimasi**, **Katalog material**, **Tarif upah & jasa**, dan **Template**.

### Membuat estimasi
1. Buka [Estimasi HPP](/estimasi), klik **Buat estimasi**.
2. Isi **Nama pekerjaan**, pilih **Jenis** (Kanopi, Railing, Konstruksi baja, Grating, atau Lainnya), dan **Customer**. Customer boleh diisi nanti.
3. Di **Mulai dari**, pilih template yang cocok, atau **Kosong** kalau mau isi sendiri.
4. Klik **Buat estimasi**.
5. Isi baris biaya per bagian: **Material**, **Consumable**, **Upah**, **Subkon**, **Transport & alat berat**, dan **Lain-lain**. Klik **Tambah baris** di bagian yang diperlukan.
6. Untuk material, pilih dari katalog supaya berat (kg) dan jumlah batang atau lembar dihitung otomatis. Untuk upah, subkon dan transport, pilih tarif dari katalog tarif supaya harga tidak diketik ulang.
7. Di **Ringkasan HPP**, atur **Overhead**, **Keuntungan** (persen dari HPP) dan **Pembulatan harga jual**. Hasil akhirnya **Harga jual (sebelum PPN)**.
8. Klik **Simpan estimasi**.

### Dari estimasi ke penawaran
1. Pastikan estimasi sudah disimpan, customer sudah dipilih, dan harga jual tidak 0.
2. Klik **Buat penawaran** di bawah ringkasan, lalu konfirmasi.
3. Penawaran draft terbuka. Isinya satu baris harga borongan; rincian HPP tidak ikut ke penawaran.

### Versi estimasi
- Versi yang sudah jadi penawaran dikunci, jadi angkanya tidak bisa diubah.
- Untuk menghitung ulang, klik **Versi baru**. Kalau sedang membuka versi lama, tombolnya **Lanjutkan dari v** diikuti nomor versinya.
- Semua versi terlihat di deretan v1, v2 dan seterusnya, lengkap dengan harga jualnya.
- **Simpan jadi template** menyimpan baris, harga satuan, overhead dan keuntungan untuk dipakai lagi.
- Estimasi hanya bisa dihapus selama belum ada penawaran dari estimasi itu.

### Katalog material
Daftar profil, plat, pipa dan bahan lain, lengkap dengan berat per meter atau per m² dan harganya. Harga ini dipakai saat material dipilih di estimasi.
1. Untuk ganti harga, ketik harga baru langsung di tabel, lalu klik **Simpan harga**.
2. Untuk menambah, klik **Tambah material**, isi kategori, nama, berat dan harganya.
3. Material yang tidak dicentang **Aktif** tidak muncul di pilihan estimasi.

### Tarif upah & jasa
Tarif upah, subkon dan transport. Klik **Tambah tarif**, isi **Bagian**, **Nama**, **Dihitung**, **Satuan** dan **Harga**. Tarif lalu bisa dipilih di baris Upah, Subkon atau Transport.

### Template
Template menyimpan baris biaya, overhead dan keuntungan per jenis pekerjaan. Klik **Pakai** untuk membuat estimasi dari template. Template baru dibuat dari halaman estimasi lewat **Simpan jadi template**. Saat template dipakai, harga material mengikuti katalog terbaru.

Penting: katalog dan template bawaan sudah siap, tapi harganya masih 0. Isi harga dari supplier dan upah tukangmu supaya HPP tepat.

Siapa yang bisa melihat: HPP dan margin tidak terlihat oleh peran Lapangan.

## Penawaran (/penawaran)

Surat penawaran harga ke pelanggan. Setiap penawaran yang terkirim punya link yang bisa dibuka dan disetujui pelanggan tanpa login.

### Membuat penawaran
1. Buka [Penawaran](/penawaran), klik **Buat penawaran**. Penawaran juga bisa dibuat dari halaman lead atau estimasi.
2. Di **Detail penawaran**, pilih **Pelanggan**. Kalau belum ada, tambah cepat lewat **Pelanggan baru**: cukup nama dan nomor WhatsApp, lalu klik **Tambah**.
3. Isi **Up. / kontak**, **Perihal / pekerjaan**, **Tanggal**, **Berlaku sampai**, **Termin pembayaran** dan **Pajak**.
4. Di **Item pekerjaan**, klik **Tambah item**. Isi deskripsi, rincian (opsional), qty, satuan, harga per unit dan diskon.
5. Isi **Syarat & ketentuan** (dicetak di penawaran) dan **Catatan internal** (hanya terlihat oleh tim, tidak dicetak).
6. Klik **Simpan draft**.

Pilihan **Pajak**: **PPN 12% · DPP nilai lain 11/12**, **PPN 12% dari harga penuh**, atau **Tanpa PPN**.

### Membuat penawaran lewat asisten
Kalau asisten AI sudah dinyalakan, penawaran bisa disiapkan dengan bahasa sehari-hari (peran yang boleh membuat penawaran saja):
1. Klik **Tanya**, lalu tulis pekerjaannya, misalnya "buatin penawaran pagar hollow 40x40 buat CV Maju Las, 20 meter, 450rb per meter, pakai PPN".
2. Asisten menyiapkan **Draft penawaran**: pelanggan, item, jumlah dan totalnya. Harga yang tidak disebut diambil dari penawaran sebelumnya untuk pekerjaan yang sama, atau dibiarkan kosong.
3. Klik **Buka di form**. Cek semuanya, isi yang masih kosong, lalu klik **Simpan draft**. Asisten tidak menyimpan apa pun sendiri; penawaran baru tersimpan setelah kamu klik **Simpan draft**.
4. Mau diubah? Tulis saja di chat, misalnya "harganya jadi 500rb", lalu buka lagi draft yang baru.

### Mengirim penawaran
1. Buka penawaran yang masih **Draft**. Klik **Ubah** kalau ada yang perlu diperbaiki, atau **PDF** untuk melihat hasil cetaknya.
2. Klik **Kirim ke pelanggan**, lalu konfirmasi. Status jadi **Terkirim** dan link pelanggan langsung dibuat.
3. Di kartu **Link pelanggan**, klik **Kirim via WhatsApp** atau **Kirim via email**. Kartu ini juga menunjukkan berapa kali link sudah dibuka. **Lihat** membuka halaman yang dilihat pelanggan.
4. Untuk email, isi **Kepada**, **Subjek** dan **Pesan**, centang lampiran PDF kalau perlu, lalu klik **Kirim email**.

Di link, pelanggan bisa unduh PDF, lalu klik **Setujui penawaran** atau **Tolak** dan mengisi nama serta jabatannya. Kamu dapat notifikasi saat pelanggan membuka, menyetujui atau menolak.

**Ganti link** membuat link baru. Link lama tidak bisa dibuka lagi, jadi kirim ulang link barunya ke pelanggan.

### Setelah penawaran terkirim
- Pelanggan setuju lewat telepon atau WhatsApp: klik **Disetujui**.
- Pelanggan menolak: klik **Ditolak**.
- Mau ubah harga atau isi: klik **Buat revisi**. Revisi baru mulai sebagai draft, dan penawaran lama berstatus **Direvisi**. Link pelanggan tetap sama. Selama revisi masih draft, pelanggan melihat pesan bahwa penawaran sedang diperbarui; setelah revisi dikirim, link menampilkan versi terbaru.
- Tidak jadi sama sekali: klik **Batalkan**. Penawaran yang dibatalkan tidak bisa diaktifkan lagi.
- Penawaran yang ditolak masih bisa direvisi lewat **Buat revisi**.

### Setelah disetujui
- Klik **Jadikan proyek** untuk mulai mengerjakan. Kalau proyeknya sudah ada, tombolnya **Lihat proyek**.
- Untuk pekerjaan kecil yang tidak perlu proyek, klik **Buat invoice** langsung dari penawaran.

### Arti status penawaran
- **Draft**: belum dikirim, masih bisa diubah langsung.
- **Terkirim**: sudah dikirim ke pelanggan. Perubahan harus lewat revisi.
- **Kedaluwarsa**: sudah terkirim tapi lewat tanggal berlaku.
- **Disetujui**: pelanggan setuju.
- **Ditolak**: pelanggan menolak.
- **Dibatalkan**: dibatalkan oleh kamu.
- **Direvisi**: sudah ada versi yang lebih baru.

Daftar penawaran punya tab **Semua**, **Draft**, **Terkirim**, **Disetujui** dan **Ditolak**. Isian bawaan seperti masa berlaku, pajak, syarat, kalimat pembuka dan kalimat penutup diatur di [Pengaturan, tab Dokumen](/pengaturan/dokumen).

## Proyek (/proyek)

Pekerjaan yang sudah deal: nilai kontrak, termin pembayaran, tahap pekerjaan, biaya, pengiriman dan serah terima ada di satu halaman.

### Membuat proyek
Ada dua cara:
- Dari penawaran yang **Disetujui**: klik **Jadikan proyek** di halaman penawaran. Penawaran yang disetujui tapi belum jadi proyek juga muncul di kartu **Siap dijadikan proyek** di daftar proyek, dengan tombol **Buat proyek**.
- Manual dari PO pelanggan: klik **Buat proyek** di [Proyek](/proyek).

Lalu isi formnya:
1. Isi **Nama proyek**, **Pelanggan**, **Lokasi pekerjaan**, **No. PO / SPK** dan **Tanggal PO**. Lampirkan file PO lewat **Lampirkan file PO**.
2. Isi **Tanggal mulai** dan **Target selesai**.
3. Isi **Nilai kontrak sebelum PPN** dan **Pajak**. Kalau dari penawaran, nilainya sudah terisi.
4. Atur **Termin pembayaran**. Pakai **Pola cepat** (DP 30 · Progres 40 · Pelunasan 25 · Retensi 5, DP 50 · Pelunasan 50, atau Lunas 100%) atau klik **Tambah termin**. Total semua termin harus 100%.
5. Termin yang hanya boleh ditagih setelah serah terima ditandai **Perlu BAST**.
6. Isi **Retensi ditahan (%)** kalau customer menahan sebagian dari setiap invoice termin. Biarkan 0 kalau retensi sudah jadi termin sendiri.
7. Klik **Simpan proyek**.

### Menjalankan proyek
- Klik **Lanjut ke** (diikuti nama tahap berikutnya) untuk memajukan tahap. Bisa juga klik tahapnya langsung di garis tahap.
- Tahap juga maju otomatis: saat surat jalan ditandai dikirim, proyek pindah ke **Kirim/Pasang**. Saat BAST 100% ditandatangani, proyek pindah ke **Selesai**.
- **Catat biaya** membuka form kas yang langsung terhubung ke proyek ini.
- **Ubah** untuk mengubah data, nilai kontrak dan termin.
- **Batalkan** membatalkan proyek, dengan alasan (opsional). Proyek yang batal bisa dihidupkan lagi lewat **Aktifkan lagi**.

Isi halaman proyek:
- **Nilai kontrak**, dengan bagian **Termin & penagihan**. Klik **Buat invoice** di termin yang mau ditagih. Kalau termin perlu BAST yang belum ada, tombolnya **Buat BAST dulu**. Retensi ditagih lewat **Tagih retensi**.
- **Budget vs aktual** (atau **Biaya proyek** kalau tanpa estimasi): biaya dari kas dibanding budget estimasi, dengan **Margin rencana** dan **Proyeksi margin**.
- **Pengiriman & serah terima**: surat jalan dan BAST proyek ini. Klik **Surat jalan** atau **BAST** untuk membuat yang baru.
- **Material dari gudang**, **Alat di proyek ini**, **Progress lapangan** dan **Riwayat**.

### Arti tahap proyek
- **Persiapan**, **Fabrikasi**, **Kirim/Pasang**: proyek sedang berjalan. Ketiga tahap ini dihitung sebagai proyek aktif.
- **Selesai**: pekerjaan sudah diserahkan.
- **Retensi**: masih ada retensi yang menunggu masa pemeliharaan.
- **Tutup**: proyek sudah beres.
- **Dibatalkan**: proyek tidak jadi.

Daftar proyek punya tab **Berjalan**, **Selesai** (Selesai dan Retensi), **Ditutup** (Tutup dan Dibatalkan) dan **Semua**. Filter **Tahap** punya pilihan **Lewat target** untuk proyek yang melewati target selesai.

Aturan yang sering bikin bingung:
- Paket Starter maksimal 10 proyek aktif. Selesaikan atau tutup proyek lain dulu, atau upgrade paket.
- Peran Lapangan tidak melihat nilai kontrak, HPP dan margin.

## Lapangan (/lapangan)

Halaman untuk mandor dan tim lapangan, enak dipakai dari HP. Isinya proyek yang sedang jalan. Kantor langsung melihat laporannya di halaman proyek.

### Lapor progress harian
1. Buka [Lapangan](/lapangan), pilih proyeknya.
2. Di kartu **Laporan hari ini**, isi **Tanggal**, **Progress (%)**, **Jumlah orang** dan **Pekerjaan hari ini**.
3. Isi **Kendala** kalau ada masalah (mis. material belum datang, hujan, akses ditutup). Kalau diisi, kantor langsung dapat notifikasi.
4. Tambahkan foto pekerjaan, maksimal 12 foto per laporan.
5. Klik **Kirim laporan**.

Laporan muncul di **Riwayat laporan** dan di kartu **Progress lapangan** di halaman proyek. Pembuat laporan, atau orang yang boleh mengubah proyek, bisa menghapus laporan lewat **Hapus**. Foto dari laporan lapangan juga bisa dipakai di Website.

Filter **Perlu dicek** membantu mencari proyek yang **Belum dilaporkan hari ini**, **Ada kendala**, atau **Lewat target**.

## Surat jalan & BAST (/surat-jalan)

Bukti barang dikirim dan pekerjaan diserahterimakan ke customer. Ada dua tab: **Surat jalan** dan **BAST** (halaman [BAST](/bast)).

Fitur ini ada di paket Pro dan Bisnis. Di paket Starter, dokumen yang sudah ada tetap bisa dibuka, tapi tidak bisa membuat yang baru.

### Membuat surat jalan
1. Dari halaman proyek, klik **Surat jalan** di kartu **Pengiriman & serah terima**. Bisa juga dari daftar: klik **Buat surat jalan**, pilih proyek, lalu **Lanjut**.
2. Isi **Tanggal kirim**, **Kendaraan**, **Alamat kirim**, **Penerima**, **No. HP penerima** dan **Sopir**.
3. Di **Barang dikirim**, barang dari penawaran proyek sudah terisi lengkap dengan sisa yang belum dikirim. Sesuaikan jumlahnya. Tambah lewat **Tambah dari penawaran** atau **Tambah barang lain**.
4. Isi **Catatan** kalau perlu, mis. barang mudah pecah.
5. Klik **Simpan surat jalan**.

### Mengirim dan konfirmasi diterima
1. Buka surat jalan, klik **PDF** untuk mencetak.
2. Saat barang berangkat, klik **Tandai dikirim**. Proyek otomatis pindah ke tahap **Kirim/Pasang** kalau belum.
3. Setelah barang sampai, isi **Diterima oleh** dan **Tanggal terima**. Unggah foto atau scan **Surat jalan bertanda tangan** (bisa belakangan).
4. Klik **Konfirmasi diterima**.

Draft yang salah bisa dihapus lewat **Hapus**. Surat jalan yang sudah dikirim bisa dibatalkan lewat **Batalkan**.

### Arti status surat jalan
- **Draft**: belum dikirim.
- **Dikirim**: barang dalam perjalanan.
- **Diterima**: barang sudah diterima customer.
- **Dibatalkan**: tidak berlaku.

### Membuat BAST
BAST (Berita Acara Serah Terima) adalah bukti pekerjaan sudah diserahkan.
1. Dari halaman proyek, klik **BAST** di kartu **Pengiriman & serah terima**. Bisa juga dari tab BAST: klik **Buat BAST**, lalu pilih proyek.
2. Di **Serah terima**, isi **Pekerjaan**, **Progres (%)**, **No. referensi** (nomor PO atau kontrak customer), **Tanggal** dan **Kota**.
3. Cek data **Pihak pertama** (customer yang menerima) dan **Pihak kedua** (perusahaanmu yang menyerahkan): nama, jabatan, perusahaan dan alamat. Data ini diambil otomatis dari pelanggan dan profil perusahaan.
4. Klik **Simpan BAST**.

### Tanda tangan BAST
1. Klik **PDF**, cetak, lalu minta tanda tangan kedua pihak.
2. Di kartu **Tanda tangan**, unggah scan BAST yang sudah ditandatangani.
3. Klik **Tandai ditandatangani**.

Setelah ditandatangani, BAST bisa dilampirkan ke invoice termin. Kalau progresnya 100%, proyek otomatis pindah ke **Selesai**, dan termin yang perlu BAST sudah bisa ditagih.

### Arti status BAST
- **Draft**: belum ditandatangani, masih bisa diubah atau dihapus.
- **Ditandatangani**: sudah sah dan bisa dilampirkan ke invoice.
- **Dibatalkan**: tidak berlaku.

## Invoice (/invoice)

Tagihan ke customer. Judul halamannya **Invoice & piutang**. Ada tiga tab: **Daftar invoice**, **Umur piutang** dan **Faktur pajak**. Kwitansi terbit otomatis setiap pembayaran dicatat.

Di atas daftar ada ringkasan **Total piutang** menurut umurnya. Tab status: **Semua**, **Belum lunas**, **Lewat tempo**, **Draft**, **Lunas** dan **Batal**.

### Membuat invoice
Ada empat cara:
- Invoice termin: buka proyek, di **Termin & penagihan** klik **Buat invoice** pada termin yang mau ditagih. Nilainya dihitung dari kontrak sebelum PPN.
- Invoice retensi: buka proyek, klik **Tagih retensi**.
- Dari penawaran yang disetujui tanpa proyek: klik **Buat invoice** di halaman penawaran. Item disalin dari penawaran.
- Manual: klik **Buat invoice** di [Invoice](/invoice).

Lalu:
1. Cek **Pelanggan**, **Perihal**, **Tanggal invoice**, **Jatuh tempo** dan **Pajak**. Tarif PPN mengikuti aturan yang berlaku pada tanggal invoice.
2. Untuk invoice termin, cek **Retensi ditahan (%)**. Retensi dipotong dari nilai sebelum PPN, lalu ditagih terpisah.
3. Pilih **Lampiran BAST** kalau perlu. Termin yang perlu BAST wajib memilih BAST yang sudah ditandatangani.
4. Isi **Catatan** yang mau dicetak, lalu klik **Simpan draft**.

### Mengirim invoice
1. Buka invoice draft, cek isinya lewat **PDF**. Klik **Ubah** kalau perlu.
2. Kirim PDF-nya ke customer.
3. Klik **Tandai terkirim**. Status jadi **Terkirim** dan invoice mulai dihitung sebagai piutang.

Untuk invoice yang belum lunas, kartu **Pengingat ke customer** menyiapkan pesan tagihan. Klik **Kirim lewat WhatsApp** atau **Salin pesan**.

### Mencatat pembayaran
1. Buka invoice, klik **Catat pembayaran**. Dari daftar invoice bisa juga lewat **Catat bayar**.
2. Isi **Tanggal terima** dan **Nilai yang dilunasi**. Nilai ini termasuk PPh yang dipotong customer.
3. Pilih akun di **Masuk ke rekening**.
4. Kalau customer memotong pajak, pilih di **Pajak dipotong customer**: **PPh 23** atau **PPh final 4(2)**. Cek **DPP (tanpa PPN)**, **Tarif (%)** dan **PPh dipotong**, lalu unggah bukti potong (bisa belakangan). Kalau tidak ada potongan, pilih **Tidak ada**.
5. Isi **No. referensi (opsional)** dan **Catatan (opsional)**.
6. Klik **Simpan pembayaran**.

Hasilnya: kwitansi terbit otomatis, dan uang masuk tercatat di akun kas yang dipilih. Kwitansi di atas Rp5.000.000 diberi tanda **Perlu e-meterai** (e-meterai Rp10.000). Unduh kwitansi lewat **Kwitansi PDF** di kartu **Pembayaran & kwitansi**.

Tarif PPh final 4(2) terisi otomatis kalau **Kualifikasi SBU** sudah diisi di Pengaturan, tab Dokumen.

### Salah catat pembayaran
Pembayaran invoice tidak bisa diubah dari halaman kas. Caranya:
1. Buka invoice-nya, cari pembayaran yang salah di kartu **Pembayaran & kwitansi**.
2. Klik **Hapus**, lalu konfirmasi. Uang masuk di kas ikut terhapus, dan nomor kwitansinya tidak dipakai lagi.
3. Klik **Catat pembayaran** lagi dengan angka yang benar.

### Mengubah atau membatalkan invoice
- Draft: bisa **Ubah** atau **Hapus**.
- Terkirim tapi belum ada pembayaran: bisa **Ubah** atau **Batalkan**.
- Sudah ada pembayaran: hapus pembayarannya dulu kalau perlu mengubah.
- Invoice yang dibatalkan tidak bisa diubah.

### Termin dan retensi
Termin diatur di proyek lewat **Ubah**, dan tiap termin ditagih dengan invoicenya sendiri. Termin yang ditandai **Perlu BAST** baru bisa ditagih setelah ada BAST yang ditandatangani. Retensi yang ditahan terkumpul di proyek dan ditagih lewat **Tagih retensi** setelah masa pemeliharaan, tanpa PPN karena PPN-nya sudah ditagih di invoice termin.

### Umur piutang
Tab [Umur piutang](/invoice/aging) menunjukkan invoice yang belum lunas per customer, dikelompokkan dari tanggal jatuh tempo: **Belum jatuh tempo**, lalu yang lewat 0–30 hari, 31–60 hari, 61–90 hari, dan lebih dari 90 hari. Ada **Export Excel** untuk laporan.

### Faktur pajak
Tab [Faktur pajak](/invoice/faktur-pajak) berisi faktur pajak keluaran per masa pajak.
1. Pilih masa pajak (bulan), pilih invoice yang mau diunggah, lalu klik **Unduh XML Coretax**.
2. Di Coretax, buka e-Faktur, Pajak Keluaran, Impor Data, lalu pilih file XML tadi. Periksa draf faktur, unggah dan tandatangani. NSFP terbit setelah disetujui.
3. Kembali ke Pandai, klik **Isi NSFP** di baris invoice-nya, isi nomor dan tanggal faktur, lalu **Simpan**.

Batas unggah faktur adalah tanggal 20 bulan berikutnya. Status baris: **Siap diekspor**, **Perlu dilengkapi** (mis. NPWP atau NIK pelanggan belum diisi; klik **Lengkapi di data pelanggan**), **Sudah diekspor**, dan **Ada NSFP**.

Unduh XML Coretax hanya ada di paket Bisnis. Di paket lain, nomor faktur tetap bisa dicatat di setiap invoice lewat kartu **Faktur pajak** (**Isi nomor**).

### Arti status invoice
- **Draft**: belum dikirim, belum dihitung sebagai piutang.
- **Terkirim**: sudah dikirim, belum ada pembayaran.
- **Sebagian**: sudah dibayar sebagian.
- **Lunas**: sudah dibayar penuh.
- **Jatuh tempo** atau **Lewat N hari**: belum lunas dan sudah lewat tanggal jatuh tempo.
- **Batal**: invoice dibatalkan.

Jenis invoice: **Termin**, **Retensi** dan **Biasa**.

## Pembelian (/pembelian)

PO (purchase order) ke vendor material. Harga bisa per batang atau per kg. Catat barang datang, lalu bayar dari kas. Hutang ke vendor terlihat di sini.

### Membuat PO
1. Buka [Pembelian](/pembelian), klik **Buat PO**.
2. Pilih **Vendor**. Vendor harus sudah ada dan aktif di menu Vendor.
3. Pilih **Untuk proyek**, atau **Tanpa proyek (stok gudang)** kalau untuk stok. Pembayaran PO proyek masuk ke biaya material proyek itu.
4. Isi **Tanggal PO** dan **Dikirim paling lambat**.
5. Isi barang: pakai **Tambah dari katalog material** atau **Tambah barang**. Pilih harga per satuan atau per kg.
6. Atur PPN, lalu isi **Ketentuan** dan **Catatan** (ikut dicetak di PO).
7. Klik **Simpan draft**.

### Memesan dan menerima barang
1. Buka PO draft dan cek isinya. Klik **PDF** untuk mencetak atau menyimpan.
2. Klik **Tandai dipesan** saat PDF-nya dikirim ke vendor. Setelah dipesan, tombol **WhatsApp** menyiapkan pesan ke vendor kalau nomor vendornya ada.
3. Saat barang datang, klik **Catat barang datang**. Isi **Tanggal datang**, **No. surat jalan vendor**, dan **Jumlah yang datang** per barang. Lampirkan foto surat jalan atau barang.
4. Untuk PO tanpa proyek, centang **Masuk stok** supaya barangnya masuk ke stok gudang.
5. Klik **Simpan**.

### Membayar vendor
1. Di kartu **Pembayaran**, klik **Catat pembayaran**.
2. Isi **Jumlah**, **Tanggal**, **Dari akun** dan **Kategori**. Lampirkan bukti transfer.
3. Klik **Simpan**. Pembayaran tercatat sebagai uang keluar di Kas, dan sebagai biaya material proyek kalau PO-nya untuk proyek.

Kartu itu menunjukkan **Total PO**, **Sudah dibayar** dan **Sisa hutang**. PO yang dibayar penuh diberi tanda **Lunas**.

### Arti status PO
- **Draft**: belum dipesan, masih bisa diubah atau dihapus.
- **Dipesan**: sudah dipesan ke vendor. Bisa dibatalkan selama belum ada pembayaran.
- **Datang sebagian**: sebagian barang sudah datang.
- **Diterima**: semua barang sudah datang.
- **Batal**: PO dibatalkan.

Daftar PO punya tampilan **Berjalan**, **Belum lunas** dan **Semua**, plus total **Hutang ke vendor**. Ketentuan PO bawaan diatur di Pengaturan, tab Dokumen.

## Stok material (/stok)

Material di gudang, yang diambil untuk proyek, dan sisa potongan yang masih bisa dipakai. Ada dua tab: **Stok gudang** dan **Sisa potongan** (halaman [Sisa potongan](/stok/sisa)).

### Menambah barang stok
1. Buka [Stok material](/stok), klik **Tambah barang**.
2. Isi **Nama barang**, **Satuan**, **Stok minimum** (diberi tanda kalau sisa segini), **Stok sekarang**, **Harga per satuan (Rp)**, **Lokasi** dan **Catatan**.
3. Klik **Simpan barang**.

Barang juga masuk ke stok otomatis dari PO tanpa proyek yang dicentang **Masuk stok** saat barang datang.

### Keluar masuk barang
Buka barangnya, lalu pilih:
- **Ambil untuk proyek**: pilih proyek dan jumlah. Biayanya masuk ke biaya proyek dengan harga rata-rata.
- **Kembali dari proyek**: sisa material yang dibawa balik ke gudang. Biaya proyek berkurang sebesar harga waktu diambil.
- **Stok masuk**: untuk barang yang tidak lewat PO, misalnya beli tunai di toko atau stok awal.
- **Opname**: isi hasil hitung fisik di gudang. Selisihnya dicatat otomatis.

Semua catatan ada di **Riwayat**. Catatan yang salah bisa dihapus dari sana. Jenis catatan: **Dari PO**, **Masuk**, **Ambil**, **Kembali** dan **Opname**.

Barang yang stoknya di bawah stok minimum diberi tanda **Hampir habis**, dan muncul di dashboard bagian **Stok menipis**.

### Sisa potongan (offcut)
Catat potongan pipa, hollow atau plat yang masih bisa dipakai, supaya tidak beli baru.
1. Buka tab **Sisa potongan**, klik **Catat sisa potongan**.
2. Isi **Barang**, **Ukuran**, **Jumlah**, **Sisa dari proyek** dan **Lokasi**.
3. Klik **Simpan**.
4. Saat dipakai, klik **Pakai**, pilih proyek dan tanggal, lalu **Simpan**. Kalau sudah tidak bisa dipakai, klik **Buang**. Salah pilih bisa dibalik lewat **Kembalikan**.

Status sisa potongan: **Tersedia**, **Terpakai** dan **Dibuang**.

Siapa yang bisa melihat: nilai stok dan harga rata-rata tidak terlihat oleh peran Lapangan.

## Aset & alat (/aset)

Mesin las, genset, kendaraan, alat angkat dan bangunan: ada di mana, kapan harus diservis, dan berapa biayanya.

### Menambah aset
1. Buka [Aset & alat](/aset), klik **Tambah aset**.
2. Isi **Nama aset**, **Kode** (opsional, mis. LAS-01), **Kategori**, **Kondisi**, **Merk / tipe**, dan nomor seri atau nomor rangka. Untuk kendaraan isi juga **No. polisi**.
3. Isi tempat biasanya alat disimpan.
4. Di **Hitung pemakaian**, pilih **Kilometer (odometer)** atau **Jam kerja (hour meter)** kalau servisnya dihitung per km atau jam. Pilih **Tidak pakai** kalau tidak perlu.
5. Isi **Tanggal beli**, **Harga beli (Rp)**, foto dan catatan.
6. Klik **Simpan aset**.

### Mengurus aset
Buka asetnya, lalu pakai tombol:
- **Catat servis**: isi tanggal, **Yang dikerjakan**, bengkel, **Biaya (Rp)** dan **Kondisi setelahnya**. Centang **Catat juga sebagai pengeluaran di kas** supaya biayanya langsung masuk kas. Klik **Simpan servis**.
- **Bawa ke proyek**: catat alat dibawa ke proyek mana. Kalau alat sedang di proyek, tombolnya **Pindah / kembalikan**.
- **Catat km** atau **Catat jam kerja**: isi angka odometer atau hour meter terbaru.
- **Tambah jadwal**: pengingat servis berkala, pajak STNK, KIR atau sertifikat alat angkat, diulang per bulan atau per km/jam.

Di kartu **Jadwal servis & perpanjangan**, klik **Sudah dikerjakan** setelah servis selesai. Kamu dapat notifikasi saat alat sudah waktunya servis.

Aset yang sudah dijual atau dibuang lebih baik diubah kondisinya jadi **Tidak dipakai lagi** daripada dihapus, supaya riwayatnya tetap ada.

### Arti kondisi dan jadwal
- Kondisi: **Siap pakai**, **Diservis**, **Rusak**, **Tidak dipakai lagi**.
- Jadwal servis: **Sudah waktunya**, **Segera**, **Terjadwal**, **Tidak ada jadwal**.

Siapa yang bisa melihat: harga beli dan biaya servis hanya terlihat oleh peran yang boleh melihat kas.

## Kas & biaya (/kas)

Buku kas dan bank. Judul halamannya **Kas & bank**. Semua uang masuk dan keluar dicatat di sini, termasuk pembayaran invoice, pembayaran PO dan biaya servis yang dicatat dari menu lain.

Tab di halaman ini: **Transaksi**, **Akun**, **Kategori** dan **Ekspor akuntansi**. Tab yang muncul tergantung peranmu.

### Membaca buku kas
- Di atas ada **Semua akun** dan tiap akun dengan saldonya. Klik satu akun untuk melihat transaksinya saja. Saring juga per periode, kategori, proyek, vendor, atau masuk/keluar.
- Angka ringkas: **Saldo awal**, **Masuk**, **Keluar** dan **Saldo akhir**. Klik **Tampilkan grafik** untuk arus kas dan rincian per kategori.

### Mencatat transaksi
1. Klik **Catat transaksi**.
2. Pilih **Uang keluar** atau **Uang masuk**.
3. Isi **Jumlah**, **Tanggal** dan **Keterangan**.
4. Pilih akun di **Dibayar dari** atau **Masuk ke**, lalu **Kategori**.
5. Untuk uang keluar, pilih **Dibayar ke** (vendor) supaya belanja per vendor terlihat.
6. Kalau biaya ini untuk proyek, pilih **Proyek** dan **Jenis biaya** (Material, Upah, Subkon, Lain-lain), supaya masuk hitungan laba proyek.
7. Lampirkan **Foto nota**, lalu klik **Simpan**.

Untuk mengubah atau menghapus, klik transaksinya di daftar, ubah, lalu **Simpan perubahan**, atau klik **Hapus**.

### Biaya proyek oleh tim lapangan
Peran Lapangan tidak melihat buku kas. Mereka melihat halaman **Biaya proyek** berisi biaya yang mereka catat sendiri.
1. Klik **Catat biaya**.
2. Pilih proyek, isi jumlah, keterangan dan jenis biaya, lalu lampirkan foto nota.
3. Klik **Simpan**.

Biaya yang dicatat sendiri bisa diubah sampai 24 jam setelah dicatat.

### Transfer antar akun
Untuk setor kas kecil ke bank, tarik tunai untuk kas lapangan, dan sejenisnya. Transfer tidak dihitung sebagai pemasukan atau pengeluaran.
1. Klik **Transfer**.
2. Pilih **Dari akun** dan **Ke akun**, isi **Jumlah**, **Tanggal** dan **Keterangan**.
3. Klik **Simpan transfer**.

Butuh minimal dua akun aktif. Transfer tidak bisa diubah. Kalau salah, buka transfernya, klik **Hapus transfer** (kedua sisinya ikut terhapus), lalu catat ulang.

### Akun kas dan bank
1. Buka tab [Akun](/kas/akun), klik **Tambah akun**.
2. Isi **Nama akun** (mis. BCA Operasional), **Jenis** (Kas atau Bank), **Bank** dan **Nomor rekening**.
3. Isi **Saldo awal**, yaitu saldo sebelum transaksi pertama yang dicatat di Pandai.
4. Klik **Tambah akun**.

Saldo akun dihitung dari saldo awal ditambah semua transaksinya.

Arsip akun: akun yang tidak dipakai lagi bisa diarsipkan. Klik ikon ubah di akunnya, centang **Arsipkan (tidak dipakai lagi, tidak dihitung di Semua akun)**, lalu **Simpan**. Akun yang diarsipkan:
- Tidak dihitung di **Semua akun**, di saldo dashboard, maupun di arus kas.
- Masih bisa dibuka sendiri dari tab Akun untuk melihat transaksinya.
- Uang yang dipindah dari akun arsip ke akun aktif dihitung sebagai uang masuk.

Akun hanya bisa dihapus (**Hapus akun**) kalau belum punya transaksi sama sekali.

### Kategori
Tab [Kategori](/kas/kategori) mengelompokkan pemasukan dan pengeluaran di laporan. Ada daftar **Uang masuk** dan **Uang keluar**. Ketik di **Kategori baru** lalu **Tambah**. Kategori bisa diganti nama, diarsipkan (dan dipakai lagi), atau dihapus. Kategori yang sudah dipakai tidak bisa dihapus; arsipkan saja.

### Impor dari Excel
Untuk memindahkan buku kas lama atau mutasi rekening sekaligus.
1. Klik **Impor Excel**, lalu **Unduh template** kalau perlu.
2. Klik **Pilih file Excel** (.xlsx). Kolom yang dibaca: Tanggal, Keterangan, Masuk dan Keluar (atau Kredit/Debit), dan Kategori. Kategori kosong ditebak dari keterangan.
3. Pilih akun di **Masukkan ke akun**, cek contoh barisnya, lalu klik tombol **Impor**.

Salah impor? Di **Riwayat impor**, klik **Batalkan impor**. Semua transaksi dari impor itu dihapus, termasuk yang sudah diubah.

### Ekspor akuntansi
Tab [Ekspor akuntansi](/kas/akuntansi) menyusun jurnal penjualan, pembayaran dan kas untuk diimpor ke Jurnal, Accurate, Zahir, atau diserahkan ke akuntan.
1. Pilih periode **Dari** dan **Sampai**, atau pilih Bulan lalu, Bulan ini, Tahun ini, atau Tahun lalu.
2. Klik **Unduh Excel** (jurnal, ringkasan per akun, penjualan, penerimaan dan saldo awal kas) atau **Unduh jurnal CSV**.
3. Supaya kode akunnya cocok dengan software akuntansimu, klik **Atur kode akun** di kartu **Kode akun**, lalu **Simpan kode akun**.

Siapa yang bisa apa: Pemilik, Admin dan Keuangan bisa mencatat, mengubah, impor, transfer, dan mengatur akun serta kategori. Viewer hanya melihat buku kas dan ekspor akuntansi. Lapangan hanya mencatat biaya proyek miliknya sendiri.

## Laporan (/laporan)
Halaman [Laporan](/laporan) merangkum usaha per periode: **Bulan ini**, **Kuartal ini**, atau **Tahun ini** sampai hari ini, dibanding rentang yang sama di periode sebelumnya (misalnya 1–14 Des dibanding 1–14 Nov). Bisa dibuka Pemilik, Admin, Keuangan, dan Viewer (lihat saja).
- Kartu di atas: uang masuk, penawaran menang, nilai yang ditagihkan, dan kontrak baru, lengkap dengan naik/turunnya dan garis tren 6 atau 12 bulan.
- Tab **Penjualan**: tingkat menang, ukuran penjualan dibanding periode lalu, pelanggan teratas, dan **Peluang yang bisa ditutup** (penawaran menunggu jawaban, kedaluwarsa, draft belum dikirim, leads yang waktunya di-follow up) dengan perkiraan nilai yang bisa jadi.
- Tab **Keuangan**: persentase tagihan yang dibayar tepat waktu, umur piutang, grafik dari uang masuk sampai yang tersisa per kategori biaya, dan **Uang yang bisa ditarik** (invoice lewat jatuh tempo, jatuh tempo 7 hari lagi, draft invoice, termin proyek selesai yang belum ditagih, hutang vendor).
- Tab **Proyek**: persentase proyek sesuai jadwal, margin per proyek dibanding rencana HPP, proyek per tahap, dan yang perlu ditangani (lewat target, biaya melebihi rencana, stok di bawah minimum).
Setiap baris celah punya tombol yang langsung membuka halaman untuk menyelesaikannya.

## Pelanggan (/pelanggan)

Data customer yang dipakai di penawaran, proyek, invoice dan faktur pajak.

### Menambah pelanggan
1. Buka [Pelanggan](/pelanggan), klik **Tambah pelanggan**.
2. Isi **Nama pelanggan**, **PIC / Up.** (otomatis terisi di Up. saat membuat penawaran), **Telepon / WhatsApp**, **Email** dan **Alamat**.
3. Kalau pelanggan PKP, centang **Pengusaha Kena Pajak (PKP)**. Faktur pajak dibuat atas NPWP pelanggan ini.
4. Untuk faktur pajak, isi **Identitas di faktur pajak** dan nomornya (NPWP atau NIK). Isi **NITKU cabang** kalau faktur atas cabang, dan **Pemungut PPN** kalau pelanggannya instansi pemerintah atau BUMN.
5. Klik **Simpan pelanggan**.

Untuk mengubah, klik ikon ubah di baris pelanggan. Pelanggan hanya bisa dihapus kalau belum dipakai di dokumen mana pun.

Filter **Pajak** membantu mencari pelanggan PKP, Non-PKP, atau yang **Belum ada NPWP/NIK**. Filter **Kontak** mencari yang belum punya telepon atau email.

## Vendor (/vendor)

Supplier material dan subkon. Pilih vendornya saat mencatat uang keluar di kas atau membuat PO, supaya belanja per vendor terlihat.

### Menambah vendor
1. Buka [Vendor](/vendor), klik **Tambah vendor**.
2. Isi **Nama vendor**, **Barang / jasa**, **Telepon / WhatsApp**, **Email**, **Bank**, **No. rekening**, **Atas nama**, **Alamat** dan **Catatan** (mis. termin bayar, minimal order).
3. Pastikan **Aktif** dicentang supaya vendor muncul di pilihan saat mencatat kas.
4. Klik **Simpan vendor**.

Daftar vendor menunjukkan **Total dibayar** dan **Hutang PO** per vendor. Vendor yang sudah punya transaksi tidak bisa dihapus; hilangkan centang **Aktif** kalau tidak dipakai lagi. Centang **Tampilkan nonaktif** untuk melihat vendor nonaktif.

## Website (/website)

Company profile dari data proyekmu: foto lapangan, layanan, dan form penawaran yang langsung masuk ke Leads. Menu ini hanya untuk Pemilik dan Admin.

### Membuat dan menerbitkan website
1. Buka [Website](/website). Pertama kali, isinya draf awal yang bisa langsung diubah.
2. Di **Alamat & kontak**, isi **Alamat website** dan **Nomor WhatsApp** untuk tombol chat dan form penawaran. Nama, logo, alamat workshop dan email diambil dari Profil perusahaan.
3. Isi **Bagian atas** (judul, kalimat pembuka, foto utama), lalu **Layanan**, **Proyek**, **Contoh pekerjaan** dan **Pertanyaan umum**.
4. Di bagian Proyek, pilih lewat **Tambah dari proyek**: nama, klien, lokasi dan foto laporan lapangan langsung terisi. Proyek pertama jadi proyek unggulan.
5. Foto bisa diunggah baru, atau diambil dari laporan lapangan lewat **Dari lapangan** atau **Pilih foto lapangan**.
6. Klik **Simpan**, cek lewat **Pratinjau**, lalu klik **Terbitkan**. Setelah terbit, tombolnya jadi **Lihat website**.
7. Untuk menyembunyikan dari pengunjung, klik **Sembunyikan**.

Status: **Draf** (belum terbit), **Terbit** (bisa dibuka siapa saja), atau **Offline · add-on tidak aktif**.

Penting:
- Nama klien tampil di website. Hapus kalau klien belum memberi izin.
- Website adalah add-on Rp149.000 per bulan. Selama masa coba sudah termasuk. Setelah itu website tetap online kalau add-on ikut dibayar di [Langganan](/pengaturan/langganan). Tanpa add-on, pratinjau tetap bisa dibuka, tapi tidak bisa menyimpan dan menerbitkan.

## Pengaturan (/pengaturan)

Data perusahaan dan aturan yang dipakai di semua dokumen. Semua anggota bisa membuka Pengaturan, tapi hanya Pemilik dan Admin yang bisa mengubahnya. Tab-tabnya antara lain **Profil perusahaan**, **Dokumen**, **Pengguna & akses**, **Langganan** (hanya Pemilik), **Asisten AI** dan **Log aktivitas** (Pemilik, Admin dan Viewer).

Di setiap tab, klik **Simpan perubahan** setelah mengubah, atau **Batalkan perubahan** untuk kembali.

### Profil perusahaan (/pengaturan)
- **Kop surat**: nama perusahaan, tagline, alamat workshop, email, website dan kontak. Tampil di atas setiap dokumen. Nama perusahaan juga jadi nama usaha di menu.
- **Logo, tanda tangan & stempel**: unggah gambar PNG transparan supaya rapi. Logo juga tampil di link penawaran.
- **Rekening, pajak & tanda tangan**: rekening bank, nomor dan tanggal SP PKP, penandatangan, jabatan, dan kota di tanggal dokumen. Dipakai di penawaran, invoice dan kwitansi.

### Dokumen dan template PDF (/pengaturan/dokumen)
- **Tampilan PDF**: pilih template **Klasik** (format bawaan: kop di tengah, tabel bergaris tegas) atau **Simple** (garis tipis dan lebih lega). Pilih **Warna aksen** dan **Bahasa label** (Bahasa Indonesia atau English). Pilih dokumen di **Lihat contoh** untuk pratinjau. Berlaku untuk semua PDF, termasuk link penawaran ke customer.
- **Penomoran dokumen**: atur **Kode perusahaan**, lalu **Format nomor**, **Reset nomor** dan **Nomor berikutnya** untuk Penawaran, Proyek, Invoice, Kwitansi, Surat jalan, BAST dan PO pembelian. Isi **Nomor berikutnya** untuk melanjutkan nomor dari sistem lama.
- **Invoice & pajak**: **Jatuh tempo invoice (hari)** dan **Kualifikasi SBU (jasa konstruksi)** untuk tarif PPh final 4(2). Tarif PPN dan PPh mengikuti aturan yang berlaku pada tanggal dokumen, jadi tidak perlu diubah saat tarif berganti.
- **Default penawaran baru**: **Masa berlaku (hari)**, **Pajak**, **Syarat & ketentuan**, **Kalimat pembuka** dan **Kalimat penutup**.
- **Default PO pembelian**: **Ketentuan PO**.

### Pengguna & akses (/pengaturan/pengguna)
Cara mengundang staf (Pemilik atau Admin):
1. Buka [Pengguna & akses](/pengaturan/pengguna).
2. Di **Undang pengguna**, isi **Email** orangnya dan pilih **Peran**.
3. Klik **Buat undangan**.
4. Kirim link undangan lewat **Kirim via WhatsApp**, atau salin dan kirim sendiri. Link berlaku 7 hari.
5. Orangnya membuka link, daftar (**Buat akun**) atau masuk (**Saya sudah punya akun**) dengan email yang sama persis dengan undangan, lalu klik **Gabung ke** (nama usahamu).

Undangan yang belum diterima ada di **Undangan tertunda**, bisa dikirim ulang lewat **WhatsApp** atau dibatalkan lewat **Batalkan**. Undangan ikut dihitung dalam batas pengguna paket.

Di kartu **Anggota**, ganti peran seseorang lewat pilihan perannya, atau klik ikon keluarkan untuk mengeluarkannya. Peran Pemilik tidak bisa dipindahkan dari aplikasi.

**Akses tim support Pandai**: tim support hanya bisa masuk ke data usahamu kalau diizinkan. Klik **Izinkan 24 jam** atau **Izinkan 7 hari**, dan **Cabut izin** untuk mengakhiri. Semua yang mereka ubah tercatat di log aktivitas.

### Langganan (/pengaturan/langganan)
Hanya untuk Pemilik. Isinya status langganan, pemakaian (**Pengguna**, **Proyek aktif**, **Storage**), pilihan paket dan riwayat tagihan.
1. Di **Pilih paket**, pilih **Periode bayar** Bulanan atau Tahunan. Centang add-on dulu kalau mau.
2. Klik **Pilih** diikuti nama paketnya.
3. Bayar lewat **Bayar sekarang** atau **Bayar lewat transfer**. Status berubah begitu pembayaran dikonfirmasi.

Di bawahnya ada **Ekspor semua data (.xlsx)** dan **Berhenti berlangganan**.

### Asisten AI (/pengaturan/asisten)
Asisten AI (tombol **Tanya** di pojok kanan bawah) mati sampai Pemilik atau Admin menyalakannya:
1. Buka [Asisten AI](/pengaturan/asisten).
2. Baca penjelasannya, lalu centang persetujuan bahwa data usaha diproses oleh penyedia AI.
3. Klik **Nyalakan asisten**.

Setelah menyala, semua anggota bisa bertanya lewat tombol **Tanya**. Asisten hanya membaca data dan tidak pernah menyimpan atau mengubah apa pun sendiri; draft penawaran yang disiapkannya baru tersimpan setelah anggota mengecek dan menyimpannya di form. Asisten hanya melihat data yang boleh dilihat peran si penanya. Jumlah pertanyaan per bulan dibatasi sesuai paket, sisanya tampil di bawah kotak tanya. Riwayat obrolan tersimpan 90 hari dan bisa dihapus kapan saja oleh pemiliknya. Klik **Matikan asisten** untuk mematikannya lagi. Siapa yang menyalakan atau mematikan tercatat di log aktivitas.

### Log aktivitas (/pengaturan/aktivitas)
Catatan siapa mengubah apa dan kapan. Saring lewat **Jenis data** dan **Oleh**, lalu klik **Muat lebih banyak** untuk catatan lama. Log tercatat otomatis dan tidak bisa diubah atau dihapus.

### Akun saya dan verifikasi dua langkah (/akun)
Klik namamu di kanan atas untuk membuka [Akun saya](/akun).

Ganti password:
1. Isi **Password sekarang**, **Password baru** (minimal 8 karakter) dan **Ulangi password baru**.
2. Klik **Ganti password**. Perangkat lain yang masih masuk otomatis keluar.

Mengaktifkan verifikasi dua langkah (2FA), disarankan untuk pemilik usaha:
1. Di kartu **Verifikasi dua langkah (2FA)**, klik **Aktifkan 2FA**, masukkan password, lalu **Lanjut**.
2. Scan QR di aplikasi authenticator (Google Authenticator, Microsoft Authenticator atau Authy).
3. Simpan kode cadangan di tempat aman, jangan di HP yang sama. Bisa disalin atau diunduh.
4. Masukkan **Kode 6 digit** dari aplikasi, lalu klik **Aktifkan 2FA**.

Setelah aktif, saat masuk dengan password kamu diminta kode 6 digit dari aplikasi. Centang **Ingat perangkat ini 30 hari** supaya tidak ditanya terus di HP atau laptop sendiri. Kartu ini juga punya **Buat kode cadangan baru** dan **Matikan 2FA**. Akun yang masuk dengan Google mengatur 2FA di akun Google-nya.

## Bantuan dan tanya asisten (/bantuan)
Menu [Bantuan](/bantuan) berisi panduan ini, lengkap dengan kotak cari. Kalau asisten AI sudah dinyalakan, klik tombol **Tanya** di pojok kanan bawah untuk bertanya dengan bahasa sehari-hari, misalnya "siapa yang belum bayar?" atau "cara bikin invoice termin gimana?". Jawaban bisa salah, jadi cek lagi angka penting di halamannya lewat link yang diberikan. Tandai jawaban dengan jempol atas atau bawah supaya asisten makin baik. Riwayat obrolan ada di ikon jam di atas kotak tanya.

## Peran & hak akses

Setiap anggota punya peran. Peran menentukan menu yang terlihat, angka uang yang terlihat, dan apa yang bisa diubah.

- **Pemilik**: akses penuh, termasuk langganan.
- **Admin**: semua modul, pengaturan dan pengguna. Tidak bisa membuka Langganan.
- **Keuangan**: kas, vendor, pelanggan, pembelian, stok, aset, invoice, pembayaran, surat jalan dan BAST. Bisa melihat leads, estimasi HPP, penawaran dan proyek tanpa mengubahnya.
- **Estimator**: leads, estimasi HPP, penawaran dan pelanggan. Bisa melihat proyek, vendor, pembelian, stok dan aset. Tidak bisa membuka invoice dan kas.
- **Lapangan**: update tahap proyek dan lapor progress, surat jalan dan BAST, catat biaya proyek, ambil material dari gudang, dan mengurus alat. Tidak melihat nilai kontrak, HPP, margin, maupun buku kas.
- **Viewer**: melihat semua data tanpa mengubah, misalnya untuk akuntan. Bisa membuka log aktivitas.
- **Staf**: peran lama untuk penawaran, proyek dan pelanggan. Anggota lama dengan peran ini tetap memakainya sampai perannya diganti.

Peran yang bisa diberikan saat mengundang: Admin, Keuangan, Estimator, Lapangan dan Viewer. Pilihan bawaannya Viewer.

Menu per peran:
- **Lapangan** (menu) muncul untuk Pemilik, Admin, Lapangan dan Staf.
- **Kas & biaya** muncul untuk Pemilik, Admin, Keuangan, Viewer, dan Lapangan (hanya halaman Biaya proyek).
- **Invoice** muncul untuk Pemilik, Admin, Keuangan dan Viewer.
- **Website** hanya untuk Pemilik dan Admin.
- **Pengaturan** muncul untuk semua orang, tapi hanya Pemilik dan Admin yang bisa mengubah.

Angka uang:
- Nilai kontrak proyek, nilai stok dan harga rata-rata tidak terlihat oleh peran Lapangan.
- HPP dan margin hanya terlihat oleh peran yang punya akses estimasi (semua kecuali Lapangan).
- Harga beli aset dan biaya servis hanya terlihat oleh peran yang boleh melihat kas.

Kalau kamu mencoba sesuatu di luar peranmu, muncul pesan "Peranmu tidak punya akses untuk ini". Minta Pemilik atau Admin mengubah peranmu.

## Paket & langganan

Ada tiga paket. Harga di bawah per bulan, belum termasuk PPN 11%. Harga terbaru selalu ada di [Langganan](/pengaturan/langganan).

- **Starter** (Rp299.000 per bulan, untuk bengkel las retail): 3 pengguna, 10 proyek aktif, penawaran, invoice, kwitansi, kas, storage 2 GB.
- **Pro** (Rp699.000 per bulan, untuk fabrikator B2B kecil): 10 pengguna, proyek tanpa batas, template HPP, termin dan retensi, Surat jalan & BAST, Laba per proyek, storage 10 GB.
- **Bisnis** (Rp1.490.000 per bulan, untuk fabrikator 20–50 orang): 25 pengguna, semua fitur Pro, ekspor faktur pajak ke Coretax, support prioritas, onboarding dibantu, storage 50 GB.

Fitur yang tergantung paket:
- **Surat jalan & BAST**: Pro dan Bisnis. Di Starter, dokumen lama tetap bisa dibuka.
- **Laba per proyek** di dashboard: Pro dan Bisnis.
- **Ekspor faktur pajak ke Coretax** (Unduh XML Coretax): Bisnis.
- **Add-on Website company profile**: Rp149.000 per bulan, bisa ditambahkan ke paket apa pun.

Batas paket:
- Jumlah pengguna termasuk undangan yang belum diterima.
- Proyek aktif adalah proyek di tahap Persiapan, Fabrikasi dan Kirim/Pasang.
- Kalau batas tercapai, data tetap ada, tapi tidak bisa menambah pengguna atau proyek aktif.

Siklus langganan:
- **Masa coba**: 14 hari dengan fitur Pro, add-on website ikut aktif. Pemilik melihat pengingat di minggu terakhir.
- **Aktif**: langganan sudah dibayar. Tagihan berikutnya dibuat 7 hari sebelum periode berakhir.
- **Menunggu pembayaran**: periode sudah lewat dan belum dibayar. Masa tenggang 7 hari, aplikasi masih bisa dipakai penuh.
- **Baca saja**: setelah masa tenggang, data hanya bisa dilihat dan diekspor. Tidak bisa menambah atau mengubah apa pun. Data dihapus 90 hari kemudian kalau tetap tidak dibayar.
- **Ditangguhkan**: akses dihentikan oleh Pandai. Hubungi support Pandai.

Upgrade langsung berlaku hari itu, dan sisa hari paket lama dipotong dari tagihan. Bayar tahunan gratis 2 bulan. Hanya Pemilik yang bisa memilih paket dan membayar; anggota lain diminta menghubungi owner.

## Pertanyaan umum

### Kenapa saldo kas atau bank saya minus?
Saldo dihitung dari saldo awal ditambah uang masuk dikurangi uang keluar. Biasanya minus karena:
1. **Saldo awal** akun belum diisi. Buka [Kas & biaya, tab Akun](/kas/akun), ubah akunnya, isi saldo awal sebelum transaksi pertama.
2. Pemasukan belum dicatat, misalnya pembayaran invoice belum dicatat lewat **Catat pembayaran**, atau dicatat ke akun lain.
3. Pengeluaran dicatat ke akun yang salah. Buka transaksinya dan ganti **Dibayar dari**.
4. Pindah uang antar akun (mis. tarik tunai dari bank untuk kas lapangan) dicatat sebagai pengeluaran dan pemasukan biasa, atau hanya satu sisinya. Pakai **Transfer** supaya kedua akun benar.
5. Ada impor Excel yang dobel. Cek **Riwayat impor** di halaman Impor Excel dan batalkan impor yang salah.

### Kenapa menu yang dipakai teman saya tidak ada di saya?
Menu mengikuti peran. Misalnya Invoice dan Kas tidak muncul untuk Estimator, dan Website hanya untuk Pemilik dan Admin. Minta Pemilik atau Admin mengubah peranmu di [Pengguna & akses](/pengaturan/pengguna). Fitur seperti Surat jalan & BAST juga tergantung paket; kalau paketnya tidak termasuk, muncul pemberitahuan di halamannya.

### Saya salah catat pembayaran invoice. Gimana memperbaikinya?
Buka invoice-nya, cari pembayarannya di kartu **Pembayaran & kwitansi**, klik **Hapus**. Uang masuk di kas ikut terhapus. Lalu klik **Catat pembayaran** lagi dengan angka yang benar. Pembayaran invoice tidak bisa diubah dari halaman kas.

### Penawaran sudah terkirim, tapi harganya mau diubah
Buka penawaran, klik **Buat revisi**. Ubah revisinya, lalu klik **Kirim ke pelanggan** lagi. Link pelanggan tetap sama, dan setelah revisi dikirim link itu menampilkan versi terbaru.

### Invoice sudah dibayar sebagian, tapi isinya salah
Invoice yang sudah ada pembayarannya tidak bisa diubah. Hapus pembayarannya dulu, ubah invoice-nya, lalu catat lagi pembayarannya.

### Kenapa termin pelunasan tidak bisa ditagih?
Termin itu ditandai **Perlu BAST**. Buat BAST di halaman proyek, cetak, minta tanda tangan, unggah scan-nya, lalu klik **Tandai ditandatangani**. Setelah itu tombol **Buat invoice** di termin itu muncul.

### Apa arti mode baca saja?
Langganan tidak aktif dan masa tenggang 7 hari sudah lewat. Data masih bisa dilihat dan diekspor, tapi tidak bisa menambah atau mengubah apa pun. Pemilik bisa membayar tagihan di [Langganan](/pengaturan/langganan), dan akun langsung aktif lagi setelah pembayaran dikonfirmasi. Kalau tidak dibayar, data dihapus 90 hari setelah mode baca saja dimulai.

### Bagaimana cara mengundang karyawan?
Pemilik atau Admin membuka [Pengguna & akses](/pengaturan/pengguna), mengisi email dan peran di **Undang pengguna**, lalu klik **Buat undangan**. Kirim linknya lewat **Kirim via WhatsApp**. Karyawan daftar atau masuk dengan email yang sama persis dengan undangan. Link berlaku 7 hari.

### Undangan tidak bisa dibuka atau dipakai
Kemungkinan link sudah kedaluwarsa (lebih dari 7 hari), sudah dibatalkan, atau sudah dipakai. Kalau muncul "Undangan untuk akun lain", berarti kamu masuk dengan email yang berbeda; keluar lalu masuk dengan email yang diundang. Minta admin membuat undangan baru kalau perlu.

### Kenapa tidak bisa menambah pengguna atau proyek?
Batas paket sudah tercapai. Paket Starter maksimal 3 pengguna dan 10 proyek aktif; Pro 10 pengguna; Bisnis 25 pengguna. Undangan yang belum diterima ikut dihitung. Batalkan undangan yang tidak perlu, majukan proyek yang sudah selesai ke **Selesai** atau **Tutup**, atau upgrade paket.

### Pelanggan bilang link penawaran tidak bisa dibuka
Kalau muncul "Link tidak berlaku", linknya sudah diganti lewat **Ganti link**. Buka penawarannya, salin link terbaru dari kartu **Link pelanggan**, lalu kirim ulang.

### Salah catat transfer, atau akun dan kategori kas tidak bisa dihapus
Transfer tidak bisa diubah: klik **Hapus transfer**, lalu catat ulang. Akun yang sudah punya transaksi dan kategori yang sudah dipakai tidak bisa dihapus; arsipkan saja di tab [Akun](/kas/akun) atau [Kategori](/kas/kategori).

### Kenapa saya tidak melihat nilai kontrak, HPP atau saldo kas?
Peranmu tidak punya akses ke angka itu. Peran Lapangan, misalnya, tidak melihat nilai kontrak, HPP, margin dan buku kas. Minta Pemilik atau Admin kalau kamu memang perlu.

### Biaya yang saya catat dari lapangan tidak bisa diubah lagi
Biaya yang dicatat sendiri oleh tim lapangan hanya bisa diubah sampai 24 jam setelah dicatat. Lewat dari itu, minta bagian Keuangan atau Admin memperbaikinya.

### HP hilang dan saya pakai 2FA
Di halaman masuk, setelah password, klik **HP tidak ada? Pakai kode cadangan**, lalu masukkan salah satu kode cadangan yang kamu simpan. Tiap kode hanya bisa dipakai sekali. Setelah masuk, buka [Akun saya](/akun) untuk membuat kode cadangan baru atau mengatur ulang 2FA.

### HPP di estimasi kok kecil atau 0?
Harga di katalog material dan tarif bawaan masih 0. Isi harganya di tab **Katalog material** dan **Tarif upah & jasa**. Estimasi baru akan memakai harga terbaru.
`
